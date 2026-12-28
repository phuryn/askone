import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PUBLIC_PATHS } from "@/lib/signup-source";

// A landing path the app records but the database check refuses is a sign-up
// created and never counted: create_organization_workspace catches the refusal
// (release 2 added /lean-coffee to the app only; 20261228120000 fixed it).
describe("sign-up landing paths", () => {
  it("the latest database check allows exactly the app's public paths, plus '' and 'other'", () => {
    const dir = join(process.cwd(), "supabase", "migrations");
    const latest = readdirSync(dir).filter(name => name.endsWith(".sql")).sort()
      .map(name => readFileSync(join(dir, name), "utf8"))
      .filter(sql => /landing_path\s+in\s*\(/.test(sql)).at(-1)!;
    const list = latest.slice(latest.search(/landing_path\s+in\s*\(/));
    const allowed = [...list.slice(0, list.indexOf(")")).matchAll(/'([^']*)'/g)].map(match => match[1]);
    expect(new Set(allowed)).toEqual(new Set(["", "other", ...PUBLIC_PATHS]));
    expect(allowed).toHaveLength(PUBLIC_PATHS.size + 2);
  });
});
