---
scope: L1
summary: "Project pages that live in their own repositories: the theornet/ folder, pins, deploys and local preview"
depends:
  - docs/L1-routing@04aa7fbe1e2d
code:
  - src/lib/project-pages.ts
  - src/lib/page-markdown.ts
  - projects.json
  - scripts/pin-projects.sh
  - .github/workflows/project-page.yml
  - .github/workflows/pin-projects.yml
---

# Project pages

The page at `/projects/<id>` can live in the project's own repository, in a folder named `theornet/`. An agent working on the project then changes the page and the code in one push.

This repository keeps what the pages share: the header, theme, search, base styles and the scripts behind the living canvases. Pages import those with the `@/` paths, so a change to them can break a project's page. The CI build includes every pinned page.

## The folder

| File | Purpose |
| --- | --- |
| `page.astro` | The page, a complete HTML document |
| `project.json` | `title`, `description`, `created`, `modified` and `links`, for the project list, graph and search |

Anything else, such as styles, text and images, is imported by the page with relative paths. A canvas kind that only this page draws is added with `registerLife` from `@/scripts/home-life`.

`/<id>` redirects to `/projects/<id>`.

## Markdown for agents

Adding `.md` to a page's address gives its text as Markdown, and `/llms.txt` lists the pages with the descriptions from `project.json`. Both work for every page of the site and need nothing from a project.

`src/lib/page-markdown.ts` makes the Markdown from the rendered page's `<main>`. It drops canvases, navigation, buttons and anything with `aria-hidden="true"`. Text that a button copies is kept as a code block if the page doesn't show it. A page leaves out more with `data-markdown="skip"` on an element.

## From push to deploy

1. The project's workflow calls `project-page.yml` here, which builds the site with the new page.
2. On `main` it then starts `pin-projects.yml`, using the GitHub App that also notifies Playbook.
3. That workflow moves the pin in `projects.json` to the newest commit that changed `theornet/`, runs the checks, commits and starts the deploy. A page that fails the checks is not pinned, so `main` stays deployable.

`pin-projects.yml` also runs once a day, in case step 2 was lost. To roll a page back, revert it in the project's repository: a pin changed by hand moves forward again on the next run.

`src/lib/project-pages.ts` downloads the pinned pages to `src/projects/`, which git ignores, before every build and dev server start.

## Preview

```sh
just dev-project relay /path/to/repo.relay
```

The dev server follows changes in the checkout.

## Adding a project

1. Create `theornet/` in its repository, with the two files above.
2. Copy `.github/workflows/theornet.yml` from `repo.relay` and change the id. The repository needs the app's two secrets.
3. Push that first, then add the project to `projects.json` with the commit's full hash.
