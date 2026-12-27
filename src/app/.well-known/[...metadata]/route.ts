import { getAuth } from "~/server/auth";

/** Tells apps how to sign in to the MCP server. */
export const GET = (request: Request) => getAuth().handler(request);
