import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { config } from "../src/config.js";
import { sendEmail } from "../src/lib/mailer.js";
import { lastEmail, setup } from "./helpers.js";

let ctx: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { ctx = await setup(); });
afterAll(async () => { await ctx.app.close(); await ctx.sql.end(); });
afterEach(() => { config.resendApiKey = ""; vi.unstubAllGlobals(); });

describe("sending email", () => {
  it("sends through Resend's API when RESEND_API_KEY is set", async () => {
    config.resendApiKey = "re_test";
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: "x" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await sendEmail(ctx.sql, "sent@example.com", "Verify your email", "hello");
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer re_test");
    expect(JSON.parse(init.body as string)).toMatchObject({ from: config.mailFrom, to: ["sent@example.com"], subject: "Verify your email", text: "hello" });
    expect(await lastEmail(ctx.sql, "sent@example.com")).toBeUndefined();
  });

  it("keeps sign-up working when the mail service refuses, and keeps a copy", async () => {
    config.resendApiKey = "re_bad";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("domain not verified", { status: 403 })));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await ctx.app.inject({ method: "POST", url: "/auth/signup", payload: { email: "refused@example.com", password: "correct horse battery", name: "R", careerStage: "working", confirmAge18: true, acceptTerms: true } });
    expect(r.statusCode).toBe(201);
    expect((await lastEmail(ctx.sql, "refused@example.com"))?.subject).toBe("Verify your email");
  });
});
