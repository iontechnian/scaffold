import { z } from "zod";

// Custom field values (TASKER-14), used by create_tasks, update_task and query_tasks.
const fieldScalar = z.union([z.string(), z.number()]);

export const fieldValuesInput = z
  .record(z.string(), fieldScalar.nullable())
  .describe(
    'Custom field values by field name, e.g. {"Effort": 3, "Area": "Backend", "Ship date": "2026-12-01"}. null clears a value. get_overview / getSpace list the fields of each space with their type and options.',
  );

export const fieldFilterInput = z
  .record(z.string(), z.union([fieldScalar, z.array(fieldScalar).min(1)]))
  .describe('Custom field filter by field name: a value means equality, an array means any of, e.g. {"Area": ["Backend", "Infra"], "Effort": 3}. Tasks must match every field given.');
