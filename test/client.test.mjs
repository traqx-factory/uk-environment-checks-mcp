// Starts the built server and talks to it with the official MCP client.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const client = new Client({ name: "test", version: "1" });
before(() => client.connect(new StdioClientTransport({ command: process.execPath, args: ["dist/server.mjs"] })));
after(() => client.close());
const call = async (name, args) => {
  const result = await client.callTool({ name, arguments: args });
  return { error: result.isError, text: result.content[0].text };
};

test("lists three read-only tools with descriptions", async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ["find_bathing_waters", "find_scrap_metal_dealers", "get_bathing_water"]);
  for (const tool of tools) {
    assert.ok(tool.annotations.readOnlyHint);
    for (const field of Object.values(tool.inputSchema.properties)) assert.ok(field.description);
  }
});

test("each tool answers with its source", async () => {
  const found = JSON.parse((await call("find_bathing_waters", { query: "Bournemouth" })).text);
  assert.ok(found.total_matches > 0);
  assert.match(found.source, /Open Government Licence/);
  const one = JSON.parse((await call("get_bathing_water", { id: found.bathing_waters[0].id })).text);
  assert.equal(one.name, found.bathing_waters[0].name);
  const dealers = JSON.parse((await call("find_scrap_metal_dealers", { council: "Leicester", limit: 2 })).text);
  assert.equal(dealers.returned, 2);
  assert.match(dealers.source, /Open Government Licence/);
});

test("bad input is an error, not an empty answer", async () => {
  assert.ok((await call("find_scrap_metal_dealers", {})).error);
  assert.ok((await call("get_bathing_water", { id: "nonsense" })).error);
  assert.ok((await call("find_bathing_waters", { limit: 9999 })).error);
});
