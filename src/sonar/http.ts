import { z } from 'zod';
import { Unavailable } from '../durable/errors.js';
import { retryAfter, Retryable, withRetry, type RetryOptions } from '../github/retry.js';

export interface SonarOptions extends RetryOptions {
  project: string;
  hostUrl?: string;
  token?: string;
  fetch?: typeof fetch;
  requestTimeoutMs?: number;
}

export class SonarHttp {
  private readonly host: URL;
  private readonly options: SonarOptions;
  constructor(options: SonarOptions) {
    this.options = options;
    this.host = new URL(options.hostUrl ?? 'https://sonarcloud.io');
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(this.host.hostname);
    if (this.host.username || this.host.password || (this.host.protocol !== 'https:' && !(local && this.host.protocol === 'http:'))) throw new Error('SonarQube requires HTTPS or local HTTP, without URL credentials');
    if (!options.project.trim()) throw new Error('SonarQube project is required');
  }

  async get<T>(endpoint: string, params: Record<string, string>, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> {
    const url = new URL(`/api/${endpoint}`, this.host);
    if (url.origin !== this.host.origin) throw new Error('SonarQube credentials cannot be sent to another host');
    url.search = new URLSearchParams(params).toString();
    return withRetry(async () => {
      const { response, deadline } = await this.request(url, signal);
      if (response.status === 401 || response.status === 403) throw new Error('SonarQube authentication requires a valid token with Browse permission on the project');
      if (response.status === 429 || response.status >= 500) {
        await response.body?.cancel();
        throw new Retryable('SonarQube is unavailable', retryAfter(response.headers.get('Retry-After'), (this.options.now ?? Date.now)()));
      }
      if (response.status === 404) throw new Error('SonarQube project or analysis was not found; check the project key and Browse permission');
      if (!response.ok) throw new Error(`SonarQube request failed with HTTP ${String(response.status)}`);
      const data = await this.body(response, deadline, signal);
      const checked = schema.safeParse(data);
      if (!checked.success) throw new Error('SonarQube returned an unknown response shape');
      return checked.data;
    }, this.options, signal);
  }

  private async body(response: Response, deadline: AbortSignal, signal?: AbortSignal): Promise<unknown> {
    try { return await response.json() as unknown; }
    catch (error) {
      signal?.throwIfAborted();
      if (!deadline.aborted && error instanceof SyntaxError) throw new Error('SonarQube returned invalid JSON');
      throw new Retryable('SonarQube connection failed while reading the response');
    }
  }

  private async request(url: URL, signal?: AbortSignal): Promise<{ response: Response; deadline: AbortSignal }> {
    const timeout = AbortSignal.timeout(this.options.requestTimeoutMs ?? 30_000);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      const response = await (this.options.fetch ?? fetch)(url, { redirect: 'manual', signal: combined,
        headers: this.options.token ? { Authorization: `Bearer ${this.options.token}` } : {} });
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        throw new Unavailable('SonarQube redirects are refused; configure SONAR_HOST_URL directly');
      }
      return { response, deadline: combined };
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof Unavailable) throw error;
      throw new Retryable('SonarQube connection failed');
    }
  }
}
