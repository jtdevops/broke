import "server-only";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { Agent, AuthenticationError, type SDKAgent, type SDKCustomTool, type SDKImage, type SDKJsonValue } from "@cursor/sdk";
import type { ChatMessage, Emit, Tool } from "@/lib/llm/shared";

// Cursor SDK provider. It gets the same Broke tools OpenRouter gets (the summary set from makeTools), exposed to a
// local Cursor agent as custom tools. tools: ["mcp"] keeps every built-in tool off (no shell, no file edits):
// only the MCP family stays on, and custom tools live in that family.
// Nothing is saved: each turn creates a fresh agent and replays the short history in the prompt.
const WORK_DIR = join(homedir(), ".broke", "cursor");

export const cursorModel = () => process.env.CURSOR_MODEL || "default";

const replay = (messages: ChatMessage[]) =>
  messages.length === 1
    ? messages[0].content
    : `Earlier in this chat:\n${messages.slice(0, -1).map((m) => `${m.role === "user" ? "User" : "You"}: ${m.content}`).join("\n")}\n\nNow: ${messages.at(-1)!.content}`;

// Each Broke tool becomes a custom tool. Arguments are checked with the tool's own zod schema, as in openai-compat.ts.
function customTools(tools: Tool[], emit: Emit): Record<string, SDKCustomTool> {
  const out: Record<string, SDKCustomTool> = {};
  for (const t of tools) {
    out[t.name] = {
      description: t.description,
      inputSchema: z.toJSONSchema(t.schema) as Record<string, SDKJsonValue>,
      annotations: { readOnlyHint: true, openWorldHint: false },
      execute: async (args: Record<string, SDKJsonValue>) => {
        emit(`\n\u001e${t.name}\n`);
        const parsed = t.schema.safeParse(args);
        return parsed.success
          ? t.run(parsed.data as Record<string, unknown>)
          : JSON.stringify({ error: "Invalid arguments", issues: parsed.error.issues });
      },
    };
  }
  return out;
}

export async function runCursor(o: {
  apiKey: string; model?: string | null; system: string; tools: Tool[]; messages: ChatMessage[]; emit: Emit; signal?: AbortSignal;
}) {
  mkdirSync(WORK_DIR, { recursive: true });
  const last = o.messages.at(-1)!;
  const images: SDKImage[] = (last.images ?? []).map((i) => ({ data: i.data, mimeType: i.mime }));
  const text = `${o.system}\nYou cannot browse the web: when you quote a contribution limit or tax rule, name the year and say to confirm it.\n\n${replay(o.messages)}`;
  let agent: SDKAgent | null = null;
  let abort: (() => void) | null = null;
  try {
    agent = await Agent.create({
      apiKey: o.apiKey,
      model: { id: o.model || cursorModel() },
      name: "broke ai",
      tools: ["mcp"],
      local: { cwd: WORK_DIR, settingSources: [], customTools: customTools(o.tools, o.emit) },
    });
    const run = await agent.send({ text, ...(images.length ? { images } : {}) }, {
      onDelta: ({ update }) => {
        if (update.type === "text-delta") o.emit(update.text);
      },
    });
    abort = () => void run.cancel();
    o.signal?.addEventListener("abort", abort, { once: true });
    const result = await run.wait();
    if (result.status === "error" && !o.signal?.aborted) throw new Error(result.error?.message ?? "Cursor run failed");
  } catch (e) {
    if (o.signal?.aborted) return;
    console.error("[broke] cursor:", e instanceof Error ? e.message : e); // never the key
    o.emit(`\n\n${e instanceof AuthenticationError ? "Cursor couldn't sign in. Check CURSOR_API_KEY on the server." : "Something went wrong talking to Cursor."}`);
  } finally {
    if (abort) o.signal?.removeEventListener("abort", abort);
    agent?.close();
  }
}
