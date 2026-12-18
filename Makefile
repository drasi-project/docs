.PHONY: help install serve preview build check sync-sources

help: ## Show available commands.
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | \
		awk 'BEGIN {FS = ":.*?## "}; {printf "  %-20s %s\n", $$1, $$2}'

install: ## Install the locked website dependencies.
	npm ci

serve: ## Prepare content and run Astro at http://localhost:4321.
	npm run dev

preview: ## Serve the built production site, including search.
	npm run preview

build: ## Build the complete static website into dist/.
	npm run build

check: ## Check types, transformations, and the built site's internal links.
	npm run check
	npm run build
	npm run check:links

sync-sources: ## Refresh snapshots from the exact revisions in sources.lock.json.
	npm run sync:sources
