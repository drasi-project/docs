// Copyright 2025 The Drasi Authors.
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

//! Drasi SSE CLI - watch a query's results through an SSE reaction.
//!
//! Creates a temporary SSE reaction that reads the query, prints the query's
//! current rows (the reaction's snapshot) and then every change, and deletes
//! the reaction on exit; or observes an existing SSE endpoint.

mod sse;

use clap::Parser;
use futures_util::StreamExt;
use std::io::Write;
use std::path::PathBuf;
use std::time::Duration;

/// Watch a Drasi Server query through an SSE reaction.
///
/// By default, adds a temporary SSE reaction that reads the query, prints the
/// query's current rows and then each change, and removes the reaction on
/// Ctrl-C. With --snapshot, prints the current rows and exits.
#[derive(Parser, Debug)]
#[command(name = "drasi-sse-cli", version, about, long_about = None)]
struct Args {
    /// Drasi Server base URL (e.g. http://localhost:8080)
    #[arg(
        short,
        long,
        env = "DRASI_SERVER_URL",
        required_unless_present = "sse_url"
    )]
    server: Option<String>,

    /// Instance containing the query
    #[arg(
        short,
        long,
        env = "DRASI_INSTANCE_ID",
        required_unless_present = "sse_url"
    )]
    instance: Option<String>,

    /// Name of the query to read
    #[arg(short, long, env = "DRASI_QUERY", required_unless_present = "sse_url")]
    query: Option<String>,

    /// Print the query's current rows and exit, instead of following changes
    #[arg(long, conflicts_with = "sse_url")]
    snapshot: bool,

    /// Observe an existing SSE endpoint without creating or deleting a reaction
    #[arg(long, conflicts_with_all = ["server", "instance", "query", "sse_port", "sse_host"])]
    sse_url: Option<String>,

    /// Show heartbeat messages (debug mode)
    #[arg(short, long, default_value_t = false)]
    debug: bool,

    /// Log received events to a file
    #[arg(short, long)]
    log_file: Option<PathBuf>,

    /// Port for the SSE reaction's HTTP listener
    #[arg(short = 'p', long, default_value_t = 8090, value_parser = clap::value_parser!(u16).range(1..))]
    sse_port: u16,

    /// Reaction bind address; any address but loopback needs the reaction's
    /// authentication, which this CLI does not configure
    #[arg(long, default_value = "127.0.0.1")]
    sse_host: std::net::IpAddr,
}

fn http_url(value: &str) -> Result<reqwest::Url, String> {
    let url = reqwest::Url::parse(value).map_err(|error| format!("Invalid URL: {error}"))?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        return Err("URL must use HTTP or HTTPS and include a host".into());
    }
    if url.fragment().is_some() {
        return Err("URL must not contain a fragment".into());
    }
    Ok(url)
}

fn instance_api_url(
    server: &str,
    instance: &str,
    segments: &[&str],
) -> Result<reqwest::Url, String> {
    if instance.is_empty() || matches!(instance, "." | "..") {
        return Err("A valid instance ID is required".into());
    }
    let mut url = http_url(server)?;
    if url.query().is_some() {
        return Err("Server base URL must not contain a query string".into());
    }
    {
        let mut path = url
            .path_segments_mut()
            .map_err(|_| "Server URL cannot be used as a base".to_string())?;
        path.pop_if_empty()
            .extend(["api", "v1", "instances", instance])
            .extend(segments);
    }
    Ok(url)
}

fn reaction_api_url(
    server: &str,
    instance: &str,
    reaction: Option<&str>,
) -> Result<reqwest::Url, String> {
    match reaction {
        Some(reaction) => instance_api_url(server, instance, &["reactions", reaction]),
        None => instance_api_url(server, instance, &["reactions"]),
    }
}

/// The reaction's own listener, separate from the Server API: `segments`
/// below its root (`events`, or `snapshot` and the query name).
fn reaction_url(server: &str, port: u16, segments: &[&str]) -> Result<reqwest::Url, String> {
    let mut url = http_url(server)?;
    // The reaction serves plain HTTP; the CLI does not configure its TLS.
    url.set_scheme("http")
        .map_err(|_| "Cannot use the server host for SSE".to_string())?;
    url.set_port(Some(port))
        .map_err(|_| "Cannot set the SSE port".to_string())?;
    url.set_query(None);
    url.path_segments_mut()
        .map_err(|_| "Server URL cannot be used as a base".to_string())?
        .clear()
        .extend(segments);
    Ok(url)
}

async fn response_error(resp: reqwest::Response, operation: &str) -> String {
    let status = resp.status();
    match resp.text().await {
        Ok(text) => format!("{operation} ({status}): {text}"),
        Err(error) => format!("{operation} ({status}); could not read response: {error}"),
    }
}

/// The reaction's body for the Server's reactions collection: its name and
/// its definition entry.
fn reaction_entry(
    reaction: &str,
    query: &str,
    sse_port: u16,
    sse_host: std::net::IpAddr,
) -> serde_json::Value {
    serde_json::json!({
        "name": reaction,
        "kind": "drasi.reaction/sse",
        "description": "Temporary reaction of drasi-sse-cli",
        "inputs": [query],
        "config": {
            "host": sse_host.to_string(),
            "port": sse_port,
            "ssePath": "/events"
        }
    })
}

/// Add the SSE reaction to the instance.
async fn create_reaction(
    client: &reqwest::Client,
    server: &str,
    instance: &str,
    body: &serde_json::Value,
) -> Result<(), String> {
    let url = reaction_api_url(server, instance, None)?;
    let resp = client
        .post(url)
        .timeout(Duration::from_secs(60))
        .json(body)
        .send()
        .await
        .map_err(|e| format!("Failed to contact Drasi Server: {e}"))?;

    if resp.status().is_success() {
        Ok(())
    } else {
        Err(response_error(resp, "Failed to create reaction").await)
    }
}

/// Remove the SSE reaction from the instance.
async fn delete_reaction(
    client: &reqwest::Client,
    server: &str,
    instance: &str,
    reaction: &str,
) -> Result<(), String> {
    let url = reaction_api_url(server, instance, Some(reaction))?;
    let resp = client
        .delete(url)
        .timeout(Duration::from_secs(60))
        .send()
        .await
        .map_err(|error| format!("Failed to delete reaction '{reaction}': {error}"))?;
    if resp.status().is_success() {
        eprintln!("Reaction '{reaction}' deleted.");
        Ok(())
    } else {
        Err(response_error(resp, &format!("Failed to delete reaction '{reaction}'")).await)
    }
}

/// Writes one JSON value, pretty-printed, to stdout and the log.
fn write_json(
    value: &serde_json::Value,
    output: &mut impl Write,
    log_file: &mut Option<impl Write>,
) -> Result<(), String> {
    let pretty = serde_json::to_string_pretty(value)
        .map_err(|error| format!("Failed to format SSE JSON: {error}"))?;
    writeln!(output, "{pretty}")
        .and_then(|_| output.flush())
        .map_err(|error| format!("Failed to write stdout: {error}"))?;
    if let Some(file) = log_file.as_mut() {
        writeln!(file, "{pretty}")
            .and_then(|_| file.flush())
            .map_err(|error| format!("Failed to write event log: {error}"))?;
    }
    Ok(())
}

/// The point a snapshot was read at: frames of `alias` up to `position`
/// are already in it.
struct Cut {
    alias: String,
    position: u64,
}

/// Preserve the endpoint's JSON payload, without interpreting it, except to
/// skip heartbeats and frames a snapshot already contains.
fn handle_event(
    data: &str,
    debug: bool,
    cut: Option<&Cut>,
    output: &mut impl Write,
    log_file: &mut Option<impl Write>,
) -> Result<bool, String> {
    let value: serde_json::Value = serde_json::from_str(data)
        .map_err(|error| format!("Invalid JSON in SSE event: {error}"))?;
    if value.get("type").and_then(|value| value.as_str()) == Some("heartbeat") {
        let ts = value
            .get("ts")
            .and_then(|value| value.as_i64())
            .ok_or("Invalid SSE heartbeat: ts must be an integer timestamp")?;
        if debug {
            eprintln!("[heartbeat] ts={ts}");
        }
        return Ok(false);
    }
    if let Some(cut) = cut {
        let alias = value
            .pointer("/output/alias")
            .and_then(|value| value.as_str());
        let sequence = value.get("sequence").and_then(|value| value.as_u64());
        if let (Some(alias), Some(sequence)) = (alias, sequence) {
            if alias == cut.alias && sequence <= cut.position {
                if debug {
                    eprintln!("[skipped] sequence {sequence} is in the snapshot");
                }
                return Ok(false);
            }
        }
    }
    write_json(&value, output, log_file)?;
    Ok(true)
}

/// Connects to an SSE endpoint, retrying refused connections: a reaction is
/// acknowledged before its listener accepts them.
async fn connect(
    client: &reqwest::Client,
    url: &reqwest::Url,
) -> Result<reqwest::Response, String> {
    let deadline = tokio::time::Instant::now() + Duration::from_secs(30);
    let resp = loop {
        let attempt = tokio::time::timeout_at(
            deadline,
            client
                .get(url.clone())
                .header(reqwest::header::ACCEPT, "text/event-stream")
                .send(),
        )
        .await
        .map_err(|_| "Timed out connecting to SSE endpoint".to_string())?;
        match attempt {
            Ok(resp) => break resp,
            Err(e) if e.is_connect() && tokio::time::Instant::now() < deadline => {
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
            Err(e) => return Err(format!("Failed to connect to SSE endpoint: {e}")),
        }
    };
    if !resp.status().is_success() {
        return Err(response_error(resp, "SSE endpoint refused the connection").await);
    }
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .unwrap_or("");
    if !content_type
        .split(';')
        .next()
        .is_some_and(|value| value.trim().eq_ignore_ascii_case("text/event-stream"))
    {
        return Err(format!(
            "Expected text/event-stream, received '{content_type}'"
        ));
    }
    eprintln!("Connected to SSE stream at {url}");
    Ok(resp)
}

/// Reads the reaction's snapshot of `alias`: a JSON array of `ADD` changes,
/// and the position of the output it was read at. Waits while the reaction
/// or the query is not ready yet.
async fn read_snapshot(
    client: &reqwest::Client,
    url: &reqwest::Url,
    alias: &str,
) -> Result<(serde_json::Value, Cut), String> {
    let deadline = tokio::time::Instant::now() + Duration::from_secs(60);
    loop {
        let attempt = client
            .get(url.clone())
            .timeout(Duration::from_secs(60))
            .send()
            .await;
        let retry = match attempt {
            Ok(resp) if resp.status().is_success() => {
                let position = resp
                    .headers()
                    .get("x-drasi-output-position")
                    .and_then(|value| value.to_str().ok())
                    .and_then(|value| value.parse::<u64>().ok())
                    .ok_or("The snapshot has no x-drasi-output-position header")?;
                let rows: serde_json::Value = resp
                    .json()
                    .await
                    .map_err(|error| format!("Invalid snapshot JSON: {error}"))?;
                if !rows.is_array() {
                    return Err("The snapshot is not a JSON array".into());
                }
                let cut = Cut {
                    alias: alias.to_owned(),
                    position,
                };
                return Ok((rows, cut));
            }
            Ok(resp)
                if matches!(resp.status().as_u16(), 404 | 429 | 503)
                    && tokio::time::Instant::now() < deadline =>
            {
                resp.status().to_string()
            }
            Ok(resp) => return Err(response_error(resp, "The snapshot was refused").await),
            Err(error) if tokio::time::Instant::now() < deadline => error.to_string(),
            Err(error) => return Err(format!("Failed to read the snapshot: {error}")),
        };
        if tokio::time::Instant::now() >= deadline {
            return Err(format!("The snapshot was not ready: {retry}"));
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
}

/// Prints the events of `resp` until it ends or fails.
async fn stream_events(
    resp: reqwest::Response,
    debug: bool,
    cut: Option<Cut>,
    mut log_file: Option<std::fs::File>,
) -> Result<(), String> {
    let mut stream = resp.bytes_stream();
    let mut decoder = sse::Decoder::default();
    let mut output = std::io::stdout();

    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("Stream error: {e}"))?;
        decoder.push(&chunk, debug, |_, data| {
            handle_event(data, debug, cut.as_ref(), &mut output, &mut log_file)?;
            Ok(())
        })?;
    }
    decoder.finish()?;
    Err("SSE stream closed; notifications may have been missed. Run the CLI again to start from a new snapshot.".into())
}

/// Opens the reaction's stream, reads its snapshot of `query`, prints the
/// snapshot and then (unless `snapshot_only`) every later change.
async fn watch(
    client: &reqwest::Client,
    server: &str,
    port: u16,
    query: &str,
    snapshot_only: bool,
    debug: bool,
    mut log_file: Option<std::fs::File>,
) -> Result<(), String> {
    // The stream is opened first, so no change falls between the snapshot
    // and the stream: frames the snapshot already holds are skipped.
    let events = if snapshot_only {
        None
    } else {
        Some(connect(client, &reaction_url(server, port, &["events"])?).await?)
    };
    let snapshot_url = reaction_url(server, port, &["snapshot", query])?;
    let (rows, cut) = read_snapshot(client, &snapshot_url, query).await?;
    let count = rows.as_array().map_or(0, Vec::len);
    eprintln!(
        "Snapshot of query '{query}': {count} current row(s) at position {}.",
        cut.position
    );
    write_json(&rows, &mut std::io::stdout(), &mut log_file)?;
    let Some(events) = events else {
        return Ok(());
    };
    eprintln!("Changes follow (Ctrl-C to stop).");
    stream_events(events, debug, Some(cut), log_file).await
}

async fn run(args: Args) -> Result<(), String> {
    let log_file = args
        .log_file
        .as_ref()
        .map(|path| {
            std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(path)
                .map_err(|error| format!("Could not open event log '{}': {error}", path.display()))
        })
        .transpose()?;
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .build()
        .map_err(|error| format!("Failed to create HTTP client: {error}"))?;

    if let Some(url) = args.sse_url {
        let url = http_url(&url)?;
        return until_interrupt(async {
            let resp = connect(&client, &url).await?;
            stream_events(resp, args.debug, None, log_file).await
        })
        .await;
    }
    let server = args.server.ok_or("A server URL is required")?;
    let instance = args.instance.ok_or("An instance ID is required")?;
    let query = args
        .query
        .filter(|value| !value.is_empty() && !matches!(value.as_str(), "." | ".."))
        .ok_or("A query name is required")?;
    let uuid = uuid::Uuid::new_v4().simple().to_string();
    let reaction = format!("sse-cli-{}", &uuid[..12]);
    reaction_api_url(&server, &instance, None)?;
    reaction_url(&server, args.sse_port, &["events"])?;
    let body = reaction_entry(&reaction, &query, args.sse_port, args.sse_host);

    eprint!("Creating SSE reaction '{reaction}' for query '{query}'... ");
    if let Err(e) = create_reaction(&client, &server, &instance, &body).await {
        return Err(format!(
            "{e}\nCreation was not confirmed. Check reaction '{reaction}' in instance '{instance}' if the server completed the request despite the error."
        ));
    }
    eprintln!("done.");

    let result = until_interrupt(watch(
        &client,
        &server,
        args.sse_port,
        &query,
        args.snapshot,
        args.debug,
        log_file,
    ))
    .await;
    let cleanup = delete_reaction(&client, &server, &instance, &reaction).await;
    match (result, cleanup) {
        (Err(error), Err(cleanup)) => Err(format!("{error}\nCleanup also failed: {cleanup}")),
        (Err(error), _) | (_, Err(error)) => Err(error),
        (Ok(()), Ok(())) => Ok(()),
    }
}

/// Resolves on Ctrl-C (SIGINT) or, on Unix, SIGTERM.
async fn interrupted() -> Result<(), String> {
    #[cfg(unix)]
    {
        let mut terminate =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
                .map_err(|error| format!("Could not listen for SIGTERM: {error}"))?;
        tokio::select! {
            signal = tokio::signal::ctrl_c() => {
                signal.map_err(|error| format!("Could not listen for Ctrl-C: {error}"))
            }
            _ = terminate.recv() => Ok(()),
        }
    }
    #[cfg(not(unix))]
    tokio::signal::ctrl_c()
        .await
        .map_err(|error| format!("Could not listen for Ctrl-C: {error}"))
}

async fn until_interrupt(
    work: impl std::future::Future<Output = Result<(), String>>,
) -> Result<(), String> {
    tokio::select! {
        result = work => result,
        signal = interrupted() => {
            signal?;
            eprintln!("\nShutting down...");
            Ok(())
        }
    }
}

#[tokio::main]
async fn main() -> std::process::ExitCode {
    match run(Args::parse()).await {
        Ok(()) => std::process::ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("Error: {error}");
            std::process::ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reaction_urls_require_and_encode_the_instance() {
        for instance in ["", ".", ".."] {
            assert!(reaction_api_url("http://localhost:8080", instance, None).is_err());
        }
        assert_eq!(
            reaction_api_url("http://localhost:8080/", "a/b %", Some("r?#"))
                .unwrap()
                .as_str(),
            "http://localhost:8080/api/v1/instances/a%2Fb%20%25/reactions/r%3F%23"
        );
        let args = Args::try_parse_from([
            "drasi-sse-cli",
            "--server",
            "http://localhost:8080",
            "--instance",
            "selected",
            "--query",
            "q",
        ])
        .unwrap();
        assert_eq!(args.instance.as_deref(), Some("selected"));
        assert!(!args.snapshot);
    }

    #[test]
    fn snapshot_mode_needs_a_query_and_excludes_an_existing_endpoint() {
        let command = [
            "drasi-sse-cli",
            "-s",
            "http://localhost:8080",
            "-i",
            "selected",
            "-q",
            "q",
            "--snapshot",
        ];
        assert!(Args::try_parse_from(command).unwrap().snapshot);
        assert!(Args::try_parse_from([
            "drasi-sse-cli",
            "--sse-url",
            "http://localhost:9010/events",
            "--snapshot"
        ])
        .is_err());
    }

    #[test]
    fn existing_endpoint_mode_is_explicit_and_exclusive() {
        let direct = ["drasi-sse-cli", "--sse-url", "http://localhost:9010/events"];
        assert!(Args::try_parse_from(direct).is_ok());
        for extra in [
            ["--server", "http://localhost:8080"],
            ["--instance", "selected"],
            ["--query", "q"],
            ["--sse-port", "8091"],
            ["--sse-host", "0.0.0.0"],
        ] {
            assert!(Args::try_parse_from(direct.into_iter().chain(extra)).is_err());
        }
        assert!(Args::try_parse_from(["drasi-sse-cli"]).is_err());
        assert!(Args::try_parse_from([
            "drasi-sse-cli",
            "-s",
            "http://localhost:8080",
            "-i",
            "selected",
            "-q",
            "q",
            "-p",
            "0",
        ])
        .is_err());
    }

    #[test]
    fn reaction_reads_the_query_by_name_on_loopback_by_default() {
        let command = [
            "drasi-sse-cli",
            "-s",
            "http://localhost:8080",
            "-i",
            "selected",
            "-q",
            "q",
        ];
        let args = Args::try_parse_from(command).unwrap();
        assert_eq!(
            reaction_entry("r", "q", args.sse_port, args.sse_host),
            serde_json::json!({
                "name": "r", "kind": "drasi.reaction/sse",
                "description": "Temporary reaction of drasi-sse-cli",
                "inputs": ["q"],
                "config": {"host": "127.0.0.1", "port": 8090, "ssePath": "/events"}
            })
        );
        let remote =
            Args::try_parse_from(command.into_iter().chain(["--sse-host", "0.0.0.0"])).unwrap();
        assert_eq!(
            reaction_entry("r", "q", remote.sse_port, remote.sse_host)["config"]["host"],
            "0.0.0.0"
        );
        assert_eq!(
            reaction_url("https://server.example/api-prefix", 9090, &["events"])
                .unwrap()
                .as_str(),
            "http://server.example:9090/events"
        );
        assert_eq!(
            reaction_url("http://[::1]:8080", 9090, &["snapshot", "a b/c"])
                .unwrap()
                .as_str(),
            "http://[::1]:9090/snapshot/a%20b%2Fc"
        );
        for value in [
            "file:///tmp/events",
            "ftp://example.com",
            "http://host/#fragment",
        ] {
            assert!(http_url(value).is_err());
        }
        assert!(reaction_api_url("http://host/?query=1", "i", None).is_err());
    }

    fn printed(data: &str, cut: Option<&Cut>) -> Option<String> {
        let mut output = Vec::new();
        let mut log = Some(Vec::new());
        let written = handle_event(data, false, cut, &mut output, &mut log).unwrap();
        assert_eq!(output, log.unwrap());
        written.then(|| String::from_utf8(output).unwrap())
    }

    #[test]
    fn preserves_changes_patch_removals_identity_only_delete_and_rich_values() {
        let payload = r#"{
            "output": {"alias":"items","component":"source","port":"out"},
            "sequence": 18446744073709551615,
            "publishedAt": 123,
            "changes": [
                {"operation":"ADD","identity":{"namespace":"inventory","id":"one"},
                 "element":{"kind":"node","labels":["Item"]},
                 "after":{"nested":[null,true,{"large":18446744073709551615}],
                          "date":"2026-10-27","duration":"PT5S"}},
                {"operation":"REPLACE","identity":{"namespace":"inventory","id":"one"},"after":{"name":"café"}},
                {"operation":"PATCH","identity":{"namespace":"inventory","id":"one"},
                 "after":{"name":null},"removedProperties":["old"],"effectiveFrom":123},
                {"operation":"DELETE","identity":{"namespace":"inventory","id":"one"}}
            ],
            "extensionNumber": 123456789012345678901234567890.123456789
        }"#;
        let output = printed(payload, None).unwrap();
        let actual: serde_json::Value = serde_json::from_str(&output).unwrap();
        assert_eq!(
            actual,
            serde_json::from_str::<serde_json::Value>(payload).unwrap()
        );
        assert!(output.contains("123456789012345678901234567890.123456789"));
        assert!(actual["changes"][3].get("after").is_none());
    }

    #[test]
    fn skips_only_the_frames_of_the_snapshot_output_it_already_holds() {
        let cut = Cut {
            alias: "q".into(),
            position: 5,
        };
        let frame = |alias: &str, sequence: u64| {
            serde_json::json!({"output": {"alias": alias}, "sequence": sequence, "changes": []})
                .to_string()
        };
        assert!(printed(&frame("q", 4), Some(&cut)).is_none());
        assert!(printed(&frame("q", 5), Some(&cut)).is_none());
        assert!(printed(&frame("q", 6), Some(&cut)).is_some());
        assert!(printed(&frame("other", 1), Some(&cut)).is_some());
        assert!(printed(&frame("q", 1), None).is_some());
    }

    #[test]
    fn ignores_only_valid_heartbeats_and_reports_malformed_data() {
        let mut output = Vec::new();
        let mut log = Some(Vec::new());
        assert!(!handle_event(
            r#"{"type":"heartbeat","ts":123}"#,
            false,
            None,
            &mut output,
            &mut log
        )
        .unwrap());
        assert!(output.is_empty());
        assert!(log.as_ref().unwrap().is_empty());
        for data in [
            "not json",
            r#"{"type":"heartbeat"}"#,
            r#"{"type":"heartbeat","ts":"bad"}"#,
        ] {
            assert!(handle_event(data, false, None, &mut output, &mut log).is_err());
        }
    }

    struct BrokenWriter;

    impl Write for BrokenWriter {
        fn write(&mut self, _: &[u8]) -> std::io::Result<usize> {
            Err(std::io::Error::other("intentional write failure"))
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Err(std::io::Error::other("intentional flush failure"))
        }
    }

    #[test]
    fn reports_stdout_and_log_write_failures() {
        assert!(
            handle_event("{}", false, None, &mut BrokenWriter, &mut None::<Vec<u8>>)
                .unwrap_err()
                .contains("stdout")
        );
        assert!(
            handle_event("{}", false, None, &mut Vec::new(), &mut Some(BrokenWriter))
                .unwrap_err()
                .contains("event log")
        );
    }
}
