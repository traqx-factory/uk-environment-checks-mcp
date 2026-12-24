import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { findBathingWaters, getBathingWater } from "./bathing.mjs";
import { LookupError } from "./http.mjs";
import { findScrapMetalDealers } from "./scrap.mjs";

const server = new McpServer(
  { name: "uk-environment-checks", title: "UK Environment Checks", version: __VERSION__ },
  {
    instructions:
      "Looks up two official open datasets for England: water quality at designated bathing waters, and scrap metal dealer licences. Pass on the dates, notes and source line with your answer. Not affiliated with the Environment Agency.",
  },
);

const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

const run = (task) => async (input) => {
  try {
    return { content: [{ type: "text", text: JSON.stringify(await task(input), null, 1) }] };
  } catch (error) {
    if (!(error instanceof LookupError)) console.error(error);
    const message = error instanceof LookupError ? error.message : "Something went wrong inside this tool, so there is no answer. Please report it.";
    return { isError: true, content: [{ type: "text", text: message }] };
  }
};

server.registerTool(
  "find_bathing_waters",
  {
    title: "Find bathing waters",
    description:
      "Find designated bathing waters in England (beaches, lakes and rivers that are officially tested) by distance from a postcode, or by site name or council area. For a town, use near_postcode with a postcode in that town: query does not know towns, so it can miss some or all of a town's sites. Returns each one's latest yearly classification (Excellent, Good, Sufficient or Poor), any pollution forecast in force, and open incidents. Use it for questions such as 'is the sea clean at St Ives?' or 'which beaches near TR26 are rated Excellent?'. Does not cover Scotland, Wales, Northern Ireland or undesignated swimming spots.",
    inputSchema: {
      query: z.string().trim().min(2).max(100).optional().describe("Words from the site name or council area, e.g. 'Bournemouth' or 'Cornwall'. Every word must match. It does not match towns: 'St Ives' finds nothing and 'Torquay' finds only one of several sites, so use near_postcode for those."),
      near_postcode: z.string().trim().min(2).max(10).optional().describe("Full postcode or its first half, e.g. 'TR26 1LP' or 'TR26'. Results are then sorted by distance. It is sent to postcodes.io to find its location."),
      within_km: z.number().min(1).max(200).default(25).describe("Search radius in km. Only used with near_postcode."),
      classification: z.enum(["Excellent", "Good", "Sufficient", "Poor", "Closed"]).optional().describe("Only return sites with this latest classification."),
      water_type: z.enum(["coastal", "estuary", "lake", "river"]).optional().describe("Only return this type of water."),
      limit: z.number().int().min(1).max(50).default(10).describe("Most results to return."),
      offset: z.number().int().min(0).max(10000).default(0).describe("Results to skip. Use next_offset from the last answer to see more."),
    },
    annotations,
  },
  run(findBathingWaters),
);

server.registerTool(
  "get_bathing_water",
  {
    title: "Get one bathing water",
    description:
      "Get the full record for one designated bathing water in England: up to ten years of classifications, the latest sample's bacteria counts, any pollution forecast or incident, the water company and the location. Get the id from find_bathing_waters first.",
    inputSchema: {
      id: z.string().trim().regex(/^[a-zA-Z]{3}\d{4}-\d{5}$/, "The id looks like ukc2102-03600").describe("Site id from find_bathing_waters, e.g. 'ukc2102-03600'."),
    },
    annotations,
  },
  run(getBathingWater),
);

server.registerTool(
  "find_scrap_metal_dealers",
  {
    title: "Find scrap metal dealer licences",
    description:
      "Search the public register of scrap metal dealer licences in England, to see whether a dealer or mobile collector has a licence and when it expires. Search by business or licensee name, licence number, place or council. Give at least one; results must match all that you give. With a name, the closest names come first and name_match says how close each one is. Only 'same name' is the name you asked for; anything else, even 'nearly the same name', may be a different business. Finding nothing does not prove that a dealer is unlicensed. Does not cover waste carrier registrations, which are a separate register.",
    inputSchema: {
      name: z.string().trim().min(2).max(100).optional().describe("Business or licensee name. Each word matches the start of a word, e.g. 'church plant'. Punctuation and 'Ltd' do not matter."),
      licence_number: z.string().trim().min(1).max(50).optional().describe("Licence number, e.g. 'LEISMS0019'. Different councils can use the same number."),
      place: z.string().trim().min(2).max(100).optional().describe("Part of a site address, such as a town, street or postcode. Mobile collectors have no address, so use council for them."),
      council: z.string().trim().min(2).max(100).optional().describe("Council that issued the licence, e.g. 'Leicester' or 'County Durham'."),
      status: z.enum(["any", "in date", "expired", "unclear"]).default("any").describe("Filter by expiry date. 'unclear' means the register merged entries with different dates."),
      limit: z.number().int().min(1).max(50).default(10).describe("Most results to return."),
      offset: z.number().int().min(0).max(10000).default(0).describe("Results to skip. Use next_offset from the last answer to see more."),
    },
    annotations,
  },
  run(findScrapMetalDealers),
);

await server.connect(new StdioServerTransport());
