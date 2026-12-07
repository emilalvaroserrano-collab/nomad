# NomadGen static knowledge site

Deploy the contents of this directory (index.html at project root) on Vercel. Framework preset: Other. No build or install command required. Output directory: project root (`.`). Keep Deployment Protection disabled for this public reference site; the NomadGen loader cannot authenticate or follow redirects.

After deployment, open the homepage and copy the master reference URL (https://YOUR-PROJECT.vercel.app/knowledge/ads-creatives.md). Paste it into NomadGen Studio's Knowledge reference field and start a new project. Existing runs may retain cached references.

HTML pages are for human browsing. Markdown files are the canonical agent inputs. Keep the `/knowledge/shared/` and `/knowledge/agents/` file paths when editing or expanding. Update corresponding HTML pages after Markdown changes.

This is the public knowledge website only. The local NomadGen Python bridge, OpenCode credentials, media servers and rendering workflow are not included or hosted on Vercel. No external browser dependencies or runtime JavaScript frameworks.

Local preview: `python3 -m http.server 8000` from the extracted directory.

For the engineering submission report and original MP4 links, see [Knowledge.md](../Knowledge.md) and [README.md](../README.md) at the repository root. The runtime master handbook remains independent of any sample brand.
