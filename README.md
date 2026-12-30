
# Markdown Explorer

A web application that allows you to open folders from your local system and browse their contents. The application displays a file explorer that can be toggled on and off, and allows you to view the contents of text files with special support for Markdown files.

## Features

- Select and open folders from your local filesystem
- Browse files and folders in a hierarchical tree view
- View the contents of text files
- Toggle the file explorer visibility
- Mac OS style markdown rendering with syntax highlighting
- Copy code blocks to clipboard with notification
- Docker support for easy deployment

## Author Collaboration.

Created by Lovable and Sreeju

## Local Development

### Prerequisites

- Node.js 22.13 or later in the 22.x LTS series (or Node.js 24+)
- npm (the committed lockfile is the source of truth)

### Running the application

1. Clone the repository
2. Install dependencies
```bash
npm ci
```
3. Start the development server
```bash
npm run dev
```
4. Open `http://127.0.0.1:8080` in your browser

### Using a VS Code Dev Container

Open the repository in VS Code with the Dev Containers extension and choose
**Reopen in Container**. The container uses Node.js 22 and runs `npm ci` after
creation. Start the app in the integrated terminal with:

```bash
npm run dev
```

Open the privately forwarded port 8080 in your browser. The dev server binds to
loopback by default; do not expose it to untrusted networks or make the forwarded
port public. The container isolates Node.js and project dependencies from the host operating system; Docker and the VS Code Dev
Containers extension are required.

## Using Docker

### Building and running with Docker

```bash
# Build the Docker image
docker build -t markdown-explorer .

# Run the container
docker run -p 8080:80 markdown-explorer
```

### Using Docker Compose

```bash
# Start the application
docker-compose up -d

# Stop the application
docker-compose down
```

## Releases

Releases use a native GitHub Actions workflow with a reviewed version-bump PR. The app is private on npm and is never published to that registry.

1. Merge feature and fix PRs into `main`; Vercel continues deploying verified merge commits.
2. In **Actions → Release → Run workflow**, select the `main` branch and choose the next version increment.
3. The workflow validates the project, generates GitHub release notes, and creates a signed commit on a new `release/vX.Y.Z` branch containing only `package.json`, `package-lock.json` and `CHANGELOG.md`. It opens a release PR without writing to `main`.
4. Review the release PR, approve its workflows if GitHub requests approval, and wait for checks and the Vercel preview. Merge using GitHub's verified merge commit.
5. On that merge, the workflow validates the project again and creates the tag and GitHub Release for that exact verified commit. Ordinary merges do not publish another release until a release PR is merged.

Choose `patch` for fixes, `minor` for backwards-compatible features and `major` for breaking changes. Use normal Conventional Commit prefixes in feature PRs. Versions, tags and historical release notes are preserved.

**One-time setup:** A repository administrator must enable **Settings → Actions → General → Workflow permissions → Allow GitHub Actions to create and approve pull requests**. The workflow uses only the short-lived built-in token, with write permissions limited to the preparation and publication jobs. It does not approve or merge PRs. No personal access token or signing key is required. GitHub must actually verify the API-created commit; otherwise preparation fails closed.

PR and release checks block high-severity production findings and critical findings across all npm dependencies. Other audit severities remain visible and should be reviewed.

If preparation stops after creating a release branch, start a fresh manual run from current `main` with the same bump. The workflow reuses the incomplete branch only if it has no open PR and no commits unique to that branch; it never force-pushes. Inspect any branch with unique commits or an existing PR before proceeding. Do not disable commit verification. If `main` advances, regenerate the release notes against the reviewed changes before merging. A failed publication can be retried from the same Actions run; an existing tag pointing elsewhere is not moved.

## Markdown navigation

Table-of-contents links such as `[Introduction](#introduction)` jump to headings in the active preview. Headings use GitHub-compatible anchor IDs, including formatted and duplicate headings; common older anchors are accepted when unambiguous.

Relative Markdown links such as `[Guide](../docs/guide.md#setup)` open documents already present in the selected local folder or public GitHub snapshot. The app does not follow links outside that selection or request additional file permissions. External HTTP(S) links still open in a separate tab; raw HTML and external images remain blocked.

## Browser Compatibility

The production bundle preserves the Vite 7 browser targets (Chrome/Edge 107, Firefox 104, Safari 16) when built with Vite 8. The browser must also support the applicable file-access APIs; a folder-upload fallback is available where direct filesystem access is unsupported.

This application uses the [File System Access API](https://developer.mozilla.org/en-US/docs/Web/API/File_System_Access_API) which is currently supported in:

- Chrome 86+
- Edge 86+
- Opera 72+

It is not supported in Firefox or Safari as of the time of writing.

## Security Notes

- The application only requests read permissions for folders
- Local file reads, edits and search stay in the browser; nothing is uploaded to an application backend.
- Markdown HTML is ignored, external images are blocked by default, and unsafe links are disabled. Embedded raster images are supported.
- Vercel and Docker production responses include security headers, including a restrictive Content Security Policy.
- The Docker container serves static files only
- The scoped `@tailwindcss/typography` override uses a patched version of `postcss-selector-parser` (6.1.6). Remove the override after upstream typography releases a compatible patched dependency; rerun the audit and build before removal.

## Open a public GitHub repository

1. Click **GitHub** in the toolbar.
2. Paste a repository root URL (for example, `https://github.com/sreesreejuks/quickNotes`).
3. Optionally enter a branch, tag or commit SHA, or leave blank for the default branch.
4. Open the repository. The root README opens automatically when present; browse the file tree to open other Markdown documents.

The workspace is read-only, bound to one commit, and uses anonymous GET requests directly to `api.github.com`. No credentials, backend or persistent document cache are used. Individual files are fetched on demand and cached in a bounded in-memory cache. Closing the repository or refreshing the page clears the workspace. Links to other imported Markdown documents resolve within the same commit. External images remain blocked.

This first version imports regular non-hidden `.md` and `.markdown` files up to 1 MiB each, excludes Git LFS pointers, symlinks and submodules, and rejects truncated or very large trees. Only repository root URLs are supported; use the branch/tag field to choose another revision. The existing full-text search remains available for local folders. Repository-wide indexing/search and private GitHub access are deliberately deferred; anonymous API quotas make repeated remote searches unsuitable without a separate indexing strategy.
