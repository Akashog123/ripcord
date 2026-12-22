import { Unavailable, type Step } from '../durable/index.js';
import * as defaults from '../pipeline/steps.js';
import type { Steps } from '../pipeline/steps.js';
import type { PipelineContext } from '../pipeline/tools.js';

type Services = WeakMap<Unavailable, string>;
async function named<T>(services: Services, service: string, operation: () => Promise<T>): Promise<T> {
  try { return await operation(); }
  catch (error) {
    if (error instanceof Unavailable) services.set(error, service);
    throw error;
  }
}
function service<T extends object>(source: T, name: string, services: Services): T {
  return new Proxy(source, { get(target, property) {
    const member: unknown = Reflect.get(target, property, target);
    if (typeof member !== 'function') return member;
    if (property === 'spent' || property === 'spentMicros') return (...args: unknown[]): unknown => {
      const result: unknown = Reflect.apply(member, target, args);
      return result;
    };
    return (...args: unknown[]) => named(services, name, async () => {
      const result: unknown = await Reflect.apply(member, target, args);
      return result;
    });
  } });
}
function withServices<T extends PipelineContext>(context: T, services: Services): T {
  const tools = context.tools;
  return { ...context, tools: { ...tools, crew: service(tools.crew, 'Models', services),
    sonar: service(tools.sonar, 'SonarQube', services), github: service(tools.github, 'GitHub', services),
    tirion: (...args) => named(services, 'Tirion', () => tools.tirion(...args)) } };
}
function identify(context: PipelineContext, epoch: string, steps: Step[], services: Services): Step[] {
  return steps.map(step => {
    const annotate = async <T>(operation: () => T | Promise<T>): Promise<T> => {
      try { return await operation(); }
      catch (error) {
        if (error instanceof Unavailable) context.tools.durable.ledger.appendEvent({ shift: context.shift.id, item: context.item.key,
          level: 'WARN', kind: 'unavailable', message: error.message, data: { epoch, step: step.id, service: services.get(error) ?? null } });
        throw error;
      }
    };
    const reconcile = step.reconcile?.bind(step);
    const identified: Step = { ...step, run: (prior, signal) => annotate(() => step.run(prior, signal)),
      ...(reconcile ? { reconcile: prior => annotate(() => reconcile(prior)) } : {}) };
    return identified;
  });
}
export function identifiedSteps(source: Steps = defaults): Steps {
  const services: Services = new WeakMap();
  return { probeSteps: context => identify(context, 'probe', source.probeSteps(withServices(context, services)), services),
    writeSteps: (context, attempt) => identify(context, `write-${String(attempt)}`, source.writeSteps(withServices(context, services), attempt), services),
    proveSteps: (context, attempt, written) => identify(context, `prove-${String(attempt)}`, source.proveSteps(withServices(context, services), attempt, written), services) };
}
