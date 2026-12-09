// For MCP clients that look for the authorization server on the resource's own origin.
import { authorizationServerMetadataHandler, metadataCorsHandler } from "@clerk/mcp-tools/next";

const handler = authorizationServerMetadataHandler();
const corsHandler = metadataCorsHandler();
export { handler as GET, corsHandler as OPTIONS };
