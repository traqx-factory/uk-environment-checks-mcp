# UK Environment Checks

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-traqx-factory-uk-environment-checks-mcp-0ee071a0/badge.svg)](https://www.tensorblock.co/mcp/servers/github-traqx-factory-uk-environment-checks-mcp-0ee071a0)

An MCP server that lets AI assistants look up two sets of open official data for England:

- **Bathing water quality:** how clean the officially tested beaches, lakes and rivers are, with any pollution forecasts and incidents.
- **Scrap metal dealer licences:** who holds a licence, which council issued it and when it expires.

It's free, needs no key or account, and runs on your own computer. You need [Node.js](https://nodejs.org) 20 or later.

## Install

**Claude Code**

```bash
claude mcp add uk-environment-checks -- npx -y https://github.com/traqx-factory/uk-environment-checks-mcp/releases/download/v1.0.0/uk-environment-checks-mcp-1.0.0.tgz
```

**Claude Desktop, Cursor and other apps that use a JSON settings file**

```json
{
  "mcpServers": {
    "uk-environment-checks": {
      "command": "npx",
      "args": ["-y", "https://github.com/traqx-factory/uk-environment-checks-mcp/releases/download/v1.0.0/uk-environment-checks-mcp-1.0.0.tgz"]
    }
  }
}
```

On Windows, if the server doesn't start, use `"command": "cmd"` and put `"/c", "npx"` at the start of `args`.

**Claude Desktop, without a settings file:** download the `.mcpb` file from the [latest release](https://github.com/traqx-factory/uk-environment-checks-mcp/releases/latest) and open it with Claude Desktop. This way doesn't need Node.js.

## Glama listing

[![UK Environment Checks MCP server](https://glama.ai/mcp/servers/traqx-factory/uk-environment-checks-mcp/badges/score.svg)](https://glama.ai/mcp/servers/traqx-factory/uk-environment-checks-mcp)

You can look through the tools and see Glama's score on [our Glama listing](https://glama.ai/mcp/servers/traqx-factory/uk-environment-checks-mcp).

## Things to ask

- "Which beaches within 10 km of TR26 1LP are rated Excellent?"
- "Has the water at Bournemouth got better or worse over the last ten years?"
- "Does this scrap dealer in Leicester have a licence that's in date?"

## Tools

| Tool | What it does | Main inputs |
|---|---|---|
| `find_bathing_waters` | Finds tested sites, with their latest yearly classification and any warnings | `query`, `near_postcode`, `within_km`, `classification`, `water_type` |
| `get_bathing_water` | Gives one site's history for up to ten years, its latest sample and its location | `id` |
| `find_scrap_metal_dealers` | Searches licences, with expiry dates | `name`, `licence_number`, `place`, `council`, `status` |

All three only read data. Searches return 10 results at a time unless you ask for more, up to 50, and say how to get the rest.

## What to know before relying on it

- **England only.** Scotland, Wales and Northern Ireland publish their own data.
- **For a town, search by postcode.** The official data lists site names and council areas, not towns. Searching for "St Ives" by name finds nothing, though there are tested beaches there. Searching by a postcode in the town finds them.
- **A classification isn't today's water quality.** It's yearly and uses up to four years of samples. Sampling and most forecasts stop outside the May to September season. Check the official page and the signs at the site before you swim.
- **Some warnings in the official data were never closed.** The server gives the start date and says when one may be out of date.
- **The licence register can be late or incomplete.** Licence status here comes only from the expiry date. If a dealer is missing or expired, ask the council before drawing a conclusion.
- **Licence searches by name can bring back many dealers.** The closest names come first, and each result says how close its name is. Only "same name" means the name you asked for. "Nearly the same name" may be a different business, as "A B Metals" and "A & B Metals" could be.
- **Some licence entries are merged.** Where the register has put several entries under one number, the server says so and doesn't guess.

## Privacy

The server sends your search only to the official data service at `environment.data.gov.uk`. If you search by postcode, that postcode goes to [postcodes.io](https://postcodes.io), a free lookup service. TRAQX Software receives nothing. Your AI app has its own privacy terms.

The licence register is public and includes the names of licence holders, some of whom are sole traders.

## Data sources and credit

- [Bathing water quality](https://environment.data.gov.uk/bwq/profiles/): contains Environment Agency bathing water data.
- [Scrap metal dealers register](https://environment.data.gov.uk/public-register/view/search-scrap-metal-dealers): contains public sector information published by the Environment Agency.
- Both are licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
- Postcode locations come from postcodes.io. They contain OS data © Crown copyright and database right, Royal Mail data © Royal Mail copyright and database right, and National Statistics data © Crown copyright and database right.

This project isn't affiliated with or endorsed by the Environment Agency.

## For developers

```bash
npm install --include=dev
npm run build       # bundles src into dist/server.mjs
npm test            # quick tests, no internet needed
npm run test:live   # tests against the official services, and with the official MCP client
```

`dist` is kept in the repository so you can read exactly what runs. It holds the server and its libraries in one file, so nothing else is downloaded.

Found a wrong answer? Please [open an issue](https://github.com/traqx-factory/uk-environment-checks-mcp/issues) with the question you asked.

## Licence

The code is under the [MIT licence](LICENSE), with no warranty. Built by [TRAQX Software](https://traqxsoftware.com) with help from AI tools.
