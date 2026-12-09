import { metadataCorsHandler, protectedResourceMetadataHandler } from "@clerk/mcp-tools/next";
import { mcpAuthOptions } from "@/lib/agent/route";

const handler = protectedResourceMetadataHandler(mcpAuthOptions);
const corsHandler = metadataCorsHandler();
export { handler as GET, corsHandler as OPTIONS };
