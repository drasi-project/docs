export type ProductId = 'drasi-lib' | 'drasi-server' | 'drasi-kubernetes' | 'agent-activator';

export interface Product {
  id: ProductId;
  name: string;
  badge: string;
  navTag: string;
  summary: string;
  chooseIf: string[];
  tools: string;
  overview: string;
  start: { label: string; href: string };
  note?: string;
  external?: boolean;
}

// Agent Activator is documented on its own site; change this one URL when that site is published.
export const agentActivatorUrl = 'https://github.com/drasi-project/drasi-agent-activator';

export const products: Product[] = [
  {
    id: 'drasi-lib', name: 'DrasiLib', badge: 'Embedded', navTag: 'Rust library',
    summary: 'Embed change-driven processing in your own Rust application.',
    chooseIf: [
      'You are building a Rust application or service.',
      'You want Drasi inside your process, fed by your own data and components.',
      'You want to control configuration, resources, and lifecycle in code.',
    ],
    tools: 'Rust, Cargo, and async Rust',
    overview: '/0.10/drasi-lib/',
    start: { label: 'Read the developer guide', href: '/0.10/drasi-lib/tutorials/developer-guide/' },
  },
  {
    id: 'drasi-server', name: 'Drasi Server', badge: 'Standalone', navTag: 'Service',
    summary: 'Run Drasi as a standalone service that you configure rather than code.',
    chooseIf: [
      'Your applications use any language and receive changes over HTTP, gRPC, or Server-Sent Events.',
      'You want to describe Sources, queries, and Reactions in YAML.',
      'You want a process or container that you manage through a REST API or Web UI.',
    ],
    tools: 'YAML, a terminal, and optionally Docker',
    overview: '/0.10/drasi-server/',
    start: { label: 'Get started with Drasi Server', href: '/0.10/drasi-server/tutorials/getting-started/' },
  },
  {
    id: 'drasi-kubernetes', name: 'Drasi for Kubernetes', badge: 'Platform · 0.9', navTag: 'Kubernetes · 0.9',
    summary: 'Run Drasi as a platform on your Kubernetes cluster.',
    chooseIf: [
      'You operate Kubernetes and want Drasi to run on your cluster.',
      'You want to manage Sources, queries, and Reactions as resources with the Drasi CLI.',
    ],
    tools: 'kubectl, the Drasi CLI, and YAML resources',
    overview: '/0.10/drasi-kubernetes/',
    start: { label: 'Get started on Kubernetes', href: '/0.9/drasi-kubernetes/getting-started/' },
    note: 'Drasi for Kubernetes is documented in version 0.9.',
  },
  {
    id: 'agent-activator', name: 'Agent Activator', badge: 'AI agents · Preview', navTag: 'AI agents · Preview',
    summary: 'Wake AI agents at the moment something they care about happens.',
    chooseIf: [
      'You build AI agents that should act when data changes, a condition becomes true, or a deadline passes.',
      'You want one service in place of agent polling loops, cron jobs, and event handlers.',
    ],
    tools: 'REST, MCP, or A2A, and your agent runtime',
    overview: agentActivatorUrl,
    start: { label: 'Explore Agent Activator', href: agentActivatorUrl },
    note: 'Agent Activator is in preview and has its own documentation.',
    external: true,
  },
];
