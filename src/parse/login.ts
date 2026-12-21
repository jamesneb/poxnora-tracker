import { parse } from "node-html-parser";
import { Result, ok, err } from "neverthrow";

export type LoginForm = { action: string; fields: Record<string, string> };

export function parseLoginForm(html: string): Result<LoginForm, string> {
  const form = parse(html).querySelector("form[name=loginForm]");
  const action = form?.getAttribute("action");
  if (!form || !action) return err("login page has no login form");
  const hidden = Object.fromEntries(
    form
      .querySelectorAll("input[type=hidden]")
      .map((i) => [i.getAttribute("name") ?? "", i.getAttribute("value") ?? ""] as const)
      .filter(([name]) => name),
  );
  return ok({ action, fields: hidden });
}
