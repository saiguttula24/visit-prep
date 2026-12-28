// Talks to the AI model. Cloudflare Workers AI understands the widely used "chat completions" format, and so do most other
// providers: AI_API_URL and AI_MODEL switch to another one, or to the stand-in in scripts/stand-in.ts.

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}

export interface ToolDefinition {
  type: 'function';
  function: { name: string; description: string; parameters: object };
}

export interface ModelReply {
  content: string;
  toolCalls: ToolCall[];
  model: string;
  inputTokens: number;
  /** What the reply cost, in Cloudflare's units ("neurons") */
  units: number;
}

export type AskModel = (messages: ChatMessage[], tools: ToolDefinition[], signal?: AbortSignal) => Promise<ModelReply>;

/** Cloudflare's free amount for today is gone. It starts again at midnight UTC. */
export class FreeUsageUsedUp extends Error {}

/** The model was retired, does not answer, or is still overloaded after a second try. */
class ModelUnavailable extends Error {}

// The first one answers. The second one steps in when the first is slow, overloaded or gone: Cloudflare retires models from time to time.
const MODELS = ['@cf/zai-org/glm-4.7-flash', '@cf/google/gemma-4-26b-a4b-it'];
/** This model would think for up to a minute before it answers. The code checks its work anyway, so visitors do not have to wait for that. */
const OPTIONS: Record<string, object> = { '@cf/zai-org/glm-4.7-flash': { chat_template_kwargs: { enable_thinking: false } } };

// Units per million input and output tokens: developers.cloudflare.com/workers-ai/platform/pricing, December 27, 2026
const UNITS: Record<string, [input: number, output: number]> = {
  '@cf/zai-org/glm-4.7-flash': [5500, 36400],
  '@cf/google/gemma-4-26b-a4b-it': [9091, 27273],
  '@cf/openai/gpt-oss-20b': [18182, 27273],
};
// A model that is not in the list counts as an expensive one, so the daily limit still holds.
const UNKNOWN_UNITS: [input: number, output: number] = [40000, 120000];

/** In dollars for a token: 1,000 units cost 0.011. The gateway does not know the price of every model, and would leave such a model out of its limit. */
function writePrice(model: string): string {
  const [input, output] = UNITS[model] ?? UNKNOWN_UNITS;
  return JSON.stringify({ per_token_in: (input * 0.011) / 1e9, per_token_out: (output * 0.011) / 1e9 });
}

function countUnits(model: string, inputTokens: number, outputTokens: number): number {
  const [input, output] = UNITS[model] ?? UNKNOWN_UNITS;
  return (inputTokens * input + outputTokens * output) / 1e6;
}

/** 3036 and 4006: the account has no units left. 2045: the spend limit of the gateway is reached. The text also contains random ids, so only this field counts. */
const USED_UP = /"code":\s*(?:2045|3036|4006)\b/;
// A brief has about 700. More than enough, because an answer that is cut off in the middle would be useless.
const MAX_TOKENS = 3000;
const TIMEOUT = 45 * 1000;
/** Usually an answer takes one to four seconds. */
const PATIENCE = 8 * 1000;
const RETRY_AFTER = 1500;

function getApiUrl(): string | undefined {
  if (process.env.AI_API_URL) return process.env.AI_API_URL.replace(/\/+$/, '');
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  return account && `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/v1`;
}

/** Without the settings the website works as well, but only shows recorded preparations. A stand-in needs no token. */
export function isModelAvailable(): boolean {
  return !!process.env.AI_API_URL || (!!process.env.CLOUDFLARE_ACCOUNT_ID && !!process.env.CLOUDFLARE_API_TOKEN);
}

export function getModels(): string[] {
  return process.env.AI_MODEL ? [process.env.AI_MODEL] : MODELS;
}

const wait = (time: number) => new Promise((resolve) => setTimeout(resolve, time));

/** Whether an answer needs longer than this. A failure is no answer, but it is not late either. */
const isLate = (answer: Promise<unknown>, patience: number) => new Promise<boolean>((resolve) => {
  const timer = setTimeout(() => resolve(true), patience);
  const settle = () => {
    clearTimeout(timer);
    resolve(false);
  };
  answer.then(settle, settle);
});

/**
 * Asks the first model. If it fails or takes long, the next one gets the same question, and the faster answer counts.
 * A model that is gone or overloaded is not asked again during this preparation.
 */
export function createModel(models = getModels(), patience = PATIENCE): AskModel {
  const unavailable = new Set<string>();

  return async (messages, tools, signal) => {
    const finished = new AbortController();
    const stop = signal ? AbortSignal.any([signal, finished.signal]) : finished.signal;

    const ask = async ([model, ...others]: string[]): Promise<ModelReply> => {
      if (!model) throw new Error('There is no model to ask');
      const answer = askOne(model, messages, tools, stop);
      if (others.length > 0 && (await isLate(answer, patience))) {
        console.error(`The AI model ${model} takes long. The next model gets the same question.`);
        const reply = await Promise.any([answer, ask(others)]).catch(({ errors }: AggregateError) => {
          throw errors.find((error) => error instanceof FreeUsageUsedUp) ?? errors[0];
        });
        // The slower one has read the question as well, and Cloudflare counts that
        const [slower = model] = [model, ...others].filter((name) => name !== reply.model);
        return { ...reply, units: reply.units + countUnits(slower, reply.inputTokens, 0) };
      }
      return answer.catch((error: unknown) => {
        if (!(error instanceof ModelUnavailable) || others.length === 0) throw error;
        console.error(`${error.message}. The next model takes over.`);
        unavailable.add(model);
        return ask(others);
      });
    };

    try {
      const usable = models.filter((model) => !unavailable.has(model));
      return await ask(usable.length > 0 ? usable : models);
    } finally {
      finished.abort();
    }
  };
}

async function askOne(model: string, messages: ChatMessage[], tools: ToolDefinition[], signal?: AbortSignal): Promise<ModelReply> {
  const body = JSON.stringify({ model, messages, tools, tool_choice: 'auto', temperature: 0.2, max_tokens: MAX_TOKENS, ...OPTIONS[model] });
  const token = process.env.CLOUDFLARE_API_TOKEN;
  // An AI Gateway can stop everything at a spend limit, for all projects of the account together.
  const gateway = process.env.CLOUDFLARE_GATEWAY;

  for (let attempt = 1; ; attempt++) {
    const timeout = AbortSignal.timeout(TIMEOUT);
    let response: Response, text: string;
    try {
      response = await fetch(`${getApiUrl()}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }), ...(gateway && { 'cf-aig-gateway-id': gateway, 'cf-aig-custom-cost': writePrice(model) }) },
        body,
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      text = await response.text();
    } catch (error) {
      if (signal?.aborted) throw error;
      // The reason, for example a refused connection, is hidden in the cause.
      const reason = error instanceof Error && error.cause instanceof Error ? error.cause : error;
      throw new ModelUnavailable(`The AI model ${model} cannot be reached: ${reason instanceof Error ? reason.message : reason}`);
    }

    if (response.ok) return readReply(text, model);
    if (response.status === 429 && USED_UP.test(text)) throw new FreeUsageUsedUp('The free usage for today is used up');

    const problem = `The AI model ${model} answered with ${response.status}: ${text.slice(0, 300)}`;
    const isBusy = response.status === 429 || response.status >= 500;
    const isGone = response.status === 404 || response.status === 410;
    if (isGone || (isBusy && attempt === 2)) throw new ModelUnavailable(problem);
    if (!isBusy) throw new Error(problem);
    await wait(RETRY_AFTER);
    signal?.throwIfAborted();
  }
}

interface Completion {
  choices?: { message?: { content?: string | null; tool_calls?: { id?: string; function?: { name?: string; arguments?: unknown } }[] | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

function readReply(text: string, model: string): ModelReply {
  const { choices, usage } = JSON.parse(text) as Completion;
  const message = choices?.[0]?.message;
  const inputTokens = usage?.prompt_tokens ?? 0;
  return {
    content: message?.content ?? '',
    toolCalls: (message?.tool_calls ?? []).flatMap(({ id, function: called }, position) => (called?.name ? [{
      id: id || `call_${position}`,
      type: 'function' as const,
      // Some models send the arguments as an object instead of as text
      function: { name: called.name, arguments: typeof called.arguments === 'string' ? called.arguments : JSON.stringify(called.arguments ?? {}) },
    }] : [])),
    model,
    inputTokens,
    units: countUnits(model, inputTokens, usage?.completion_tokens ?? 0),
  };
}
