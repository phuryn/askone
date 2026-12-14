import "server-only";
import { headers } from "next/headers";
import { hasClerkClientCookie } from "./public-signed-in";

/** Match document.cookie's raw values and preserve repeated cookie names. */
export async function readPublicSignedIn(): Promise<boolean> {
  return hasClerkClientCookie((await headers()).get("cookie") ?? "");
}
