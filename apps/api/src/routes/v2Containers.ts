import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authenticate, requireScreen, userHasScreen } from '../auth.js';
import { checkGate, doRuleRefusal, gateDoRulesEnabled, gateRulesEnabled } from '../gateCheck.js';
import { notFound, parseOr422 } from '../http.js';
import { supabase } from '../supabase.js';
import { recordTntCompletions } from '../tntRecords.js';
import { fromContainerRow, toTaskInsert, type ContainerRow } from '../v2Mappers.js';

const CONTAINER_SELECT = '*, sections(*, tasks(*), tnt_records(*))';

const taskInputSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  workerId: z.string().nullable(),
  state: z.enum(['pending', 'running', 'done', 'na']),
  startedAt: z.number().nullable(),
  elapsedSec: z.number(),
  completedAt: z.string().nullable().optional(),
  optional: z.boolean().optional(),
  estHrs: z.number(),
  site: z.string().nullable(),
  ownerType: z.string().optional(),
  dependsOn: z.array(z.string()).optional(),
  scheduledFor: z.string().nullable().optional(),
});

/** A new task added to a container after Gate-In — the one thing the fixed
 * Gate-In builders can't do. Worker/schedule are set in the same request
 * since the only place this is ever called from (AssignWorkDialog's "add a
 * task" flow) picks a worker and a date in the same step anyway. */
const addTaskSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  workerId: z.string().nullable(),
  site: z.string().nullable(),
  ownerType: z.string().optional(),
  scheduledFor: z.string().nullable().optional(),
});

/** A retrofit survey on a container that was gated in without one — today,
 * only the IMS "Add to yard" one-click flow produces that (a clean,
 * auto-"ready" survey with zero sections, by direct request, so a fast
 * arrival isn't blocked on a full inspection). This is the other half of
 * that flow staying a choice rather than a one-way door: if someone later
 * decides a fast-added container does need a real look, this is where that
 * goes. */
const runSurveySchema = z.object({
  outcome: z.enum(['ready', 'needs-work']),
  fields: z.array(z.record(z.string(), z.unknown())),
  sections: z.array(z.object({ kind: z.enum(['painting', 'pti', 'cleaning', 'all_rounder']), tasks: z.array(taskInputSchema) })),
});

/** `gateIn`/`gateOut` are otherwise a loosely-typed bag (`GateLogEntry`'s full
 * shape, mirrored client-side in mockV2.ts) — deliberately not fully
 * reproduced here, since most of its fields (photos, PTI/survey leftovers,
 * etc.) are historical-record shape, not user input, and a strict schema
 * for all of it would be one more place to keep in sync with that type.
 *
 * Only `gateOut` gets a required-fields check, not `gateIn` — confirmed live
 * (2026-11-23) that `GateFormDialog.tsx`'s `confirmGateOut` is the *only*
 * place a non-null `gateOut` is ever constructed, so this can be required
 * unconditionally. `gateIn` has no such single writer: IMS's one-click
 * "Add to yard" (`imsQuickAdd.ts`'s `buildQuickAddContainer`, used by both
 * `ImsStock.tsx` and `ImsQuickAddDialog.tsx`) deliberately submits a
 * `gateIn` with `location`/`transporterName`/`vehicleNumber` all left `''`,
 * by direct request ("no transport/vehicle details") — a blanket
 * requirement here would reject every quick-add instead of just closing
 * the gap. That gap (the real Gate-In *form* not enforcing its own
 * `required` fields — Modal's body/footer are plain divs, not a real
 * `<form>`, so native `required` never actually validated anything) is
 * closed client-side instead, in `GateFormDialog.tsx`'s own `validate()`. */
function requireGateOutFields(v: Record<string, unknown> | null | undefined): boolean {
  if (v === null || v === undefined) return true;
  for (const key of ['location', 'transporterName', 'vehicleNumber', 'orderNumber']) {
    if (typeof v[key] !== 'string' || (v[key] as string).trim() === '') return false;
  }
  return true;
}

const GATE_OUT_FIELDS_MESSAGE = 'Location, Transporter Name, Vehicle Number, and Order Number are required on a gate-out.';

const createContainerSchema = z.object({
  id: z.string().min(1),
  typeCode: z.string().min(1),
  size: z.string().min(1),
  color: z.string().nullable(),
  priority: z.boolean(),
  registeredAt: z.string(),
  currentSite: z.string().nullable(),
  readyAt: z.string().nullable(),
  departedAt: z.string().nullable(),
  survey: z
    .object({ performedAt: z.string(), outcome: z.enum(['ready', 'needs-work']), fields: z.array(z.record(z.string(), z.unknown())) })
    .nullable(),
  gateIn: z.record(z.string(), z.unknown()).nullable(),
  gateOut: z.record(z.string(), z.unknown()).nullable().refine(requireGateOutFields, { message: GATE_OUT_FIELDS_MESSAGE }),
  sections: z.array(z.object({ kind: z.enum(['painting', 'pti', 'cleaning', 'all_rounder']), tasks: z.array(taskInputSchema) })),
});

/** Every field a container-level mutator (setPriority, markReady, gateOut,
 * updateContainer, the container-edit form) might send, in one loosely
 * validated bag — mirrors `mapContainer`'s own generic `{...c, ...updates}`
 * shape on the client, rather than one endpoint per action. */
const patchContainerSchema = z
  .object({
    typeCode: z.string().optional(),
    size: z.string().optional(),
    color: z.string().nullable().optional(),
    priority: z.boolean().optional(),
    currentSite: z.string().nullable().optional(),
    readyAt: z.string().nullable().optional(),
    readyPhotoUrls: z.array(z.string()).optional(),
    departedAt: z.string().nullable().optional(),
    gateOut: z.record(z.string(), z.unknown()).nullable().optional().refine(requireGateOutFields, { message: GATE_OUT_FIELDS_MESSAGE }),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });

/** Editing a container's type/size/color is Yard Board's alone now, by
 * direct request — Live Board's own detail drawer no longer even offers
 * the control, and this is the server-side half of that: a request that
 * touches any of these fields needs 'yard' specifically, not just 'live' or
 * 'yard' like the rest of this endpoint's fields (priority/ready/gate-out),
 * which both screens' drawers still legitimately send.
 *
 * All-or-nothing by design, not per-field: today no real caller ever mixes a
 * yard-only field with a shared one in the same request (every mutator below
 * sends its own fixed shape), so this is safe as written. If a future caller
 * ever did combine them, the whole request would require 'yard', silently
 * blocking what would otherwise be a legitimate 'live'-only edit of the
 * shared field — worth revisiting with a per-field split if that happens. */
const YARD_ONLY_PATCH_FIELDS = ['typeCode', 'size', 'color'];

const CONTAINER_FIELD_MAP: Record<string, string> = {
  typeCode: 'type_code',
  size: 'size',
  color: 'color',
  priority: 'priority',
  currentSite: 'current_site',
  readyAt: 'ready_at',
  readyPhotoUrls: 'ready_photo_urls',
  departedAt: 'departed_at',
  gateOut: 'gate_out',
};

function toDbContainerPatch(body: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) {
    const col = CONTAINER_FIELD_MAP[k];
    if (col) out[col] = v;
  }
  return out;
}

/** Same idea for one task — every field startTask/stopTask/markTaskNA/
 * assignWorker/scheduleTask/unassignTask/setTaskSite might change, in one
 * bag instead of seven endpoints. */
const patchTaskSchema = z
  .object({
    workerId: z.string().nullable().optional(),
    state: z.enum(['pending', 'running', 'done', 'na']).optional(),
    startedAt: z.number().nullable().optional(),
    elapsedSec: z.number().optional(),
    completedAt: z.string().nullable().optional(),
    site: z.string().nullable().optional(),
    scheduledFor: z.string().nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });

const TASK_FIELD_MAP: Record<string, string> = {
  workerId: 'worker_id',
  state: 'state',
  startedAt: 'started_at',
  elapsedSec: 'elapsed_sec',
  completedAt: 'completed_at',
  site: 'site',
  scheduledFor: 'scheduled_for',
};

function toDbTaskPatch(body: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) {
    const col = TASK_FIELD_MAP[k];
    if (!col) continue;
    out[col] = k === 'startedAt' && typeof v === 'number' ? new Date(v).toISOString() : v;
  }
  return out;
}

/**
 * The second, much larger slice of v2 wired to Supabase — containers, their
 * sections and tasks. Follows the exact pattern item 56 (workers) proved:
 * plain Fastify routes, `authenticate` only (no v1-style per-action
 * permission table, matching v2's single-Admin-account direction), zod for
 * shape not exhaustive business rules (the client already builds these
 * correctly; the server's job here is to catch genuinely malformed
 * requests, not re-implement every rule a second time).
 */
export async function v2ContainerRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', authenticate);

  // Every screen that actually renders container data, not just Live/Yard --
  // Worker Roster (per-worker task history), Dashboards (yard stats) and IMS
  // Stock (which containers are already in the yard) all read this too.
  app.get('/api/v2/containers', { preHandler: requireScreen('live', 'yard', 'workers', 'dashboards', 'ims-stock') }, async (_request, reply) => {
    const { data, error } = await supabase().from('containers').select(CONTAINER_SELECT).order('registered_at', { ascending: false });
    if (error) throw app.httpErrors.internalServerError(error.message);
    return reply.send({ containers: (data as ContainerRow[]).map(fromContainerRow) });
  });

  app.post('/api/v2/containers', { preHandler: requireScreen('live', 'yard') }, async (request, reply) => {
    const body = await parseOr422(createContainerSchema, request.body, reply);
    if (!body) return;

    // The agreed IMS-based Gate In rule (gateRules.ts), enforced here as well
    // as in the form so it can't be skipped. Only while GATE_RULES_ENABLED is
    // on, and only for a real Gate In form entry: IMS "Add to yard" registers
    // containers IMS already shows as Stock, so it must never be refused by
    // this rule. Only reads IMS.
    if (gateRulesEnabled() && body.gateIn?.source === 'gate-form') {
      const decision = await checkGate('in', body.id, body.typeCode, request.log);
      if (!decision.allowed) {
        return reply.code(409).send({ error: 'gate_rule', message: decision.reason ?? 'IMS does not allow this gate-in.' });
      }
    }

    // The Delivery Order rule for an off-lease gate-in (gateRules.ts): needs a
    // DO number unless an Admin overrode it with a written reason. Only for a
    // real form entry, only while GATE_DO_RULES_ENABLED is on. Reads IMS only.
    if (gateDoRulesEnabled() && body.gateIn?.source === 'gate-form') {
      const refusal = await doRuleRefusal('in', body.gateIn, { containerId: body.id, typeCode: body.typeCode, role: request.user.role }, request.log);
      if (refusal) return reply.code(409).send({ error: 'gate_rule', message: refusal });
    }

    const { error: containerErr } = await supabase()
      .from('containers')
      .insert({
        id: body.id,
        type_code: body.typeCode,
        size: body.size,
        color: body.color,
        priority: body.priority,
        registered_at: body.registeredAt,
        current_site: body.currentSite,
        ready_at: body.readyAt,
        departed_at: body.departedAt,
        survey_performed_at: body.survey?.performedAt ?? null,
        survey_outcome: body.survey?.outcome ?? null,
        survey_fields: body.survey?.fields ?? [],
        gate_in: body.gateIn,
        gate_out: body.gateOut,
      });
    if (containerErr) {
      // Postgres's unique-violation code -- `id` is the table's primary key
      // (apps/api/supabase/migrations/20261003000000_init_v2_schema.sql), so
      // this is reachable (two sessions racing to gate in the same
      // brand-new ID at once; the client-side `existingIds`/`activeIds`
      // checks can't prevent that). Previously a bare 500 leaking the raw
      // Postgres constraint message -- found live (2026-11-23) alongside the
      // gate-field validation gap, same reasoning routes/auth.ts already
      // uses for not leaking internals on a 4xx-shaped failure.
      if (containerErr.code === '23505') {
        return reply.code(409).send({
          error: 'duplicate_container_id',
          message: `${body.id} is already registered — use a different ID.`,
        });
      }
      throw app.httpErrors.internalServerError(containerErr.message);
    }

    // Best-effort cleanup if anything below fails -- not a true transaction
    // (supabase-js's REST client doesn't expose one), but `on delete
    // cascade` on sections/tasks means removing the container removes any
    // partial rows it already got, so a failed gate-in never leaves orphans.
    try {
      if (body.sections.length > 0) {
        const { data: sectionRows, error: sectionErr } = await supabase()
          .from('sections')
          .insert(body.sections.map((s) => ({ container_id: body.id, kind: s.kind })))
          .select('id, kind');
        if (sectionErr) throw sectionErr;

        const taskRows = body.sections.flatMap((s, i) => {
          const sectionId = (sectionRows as Array<{ id: string; kind: string }>)[i]!.id;
          return s.tasks.map((t) => toTaskInsert(sectionId, t));
        });
        if (taskRows.length > 0) {
          const { error: taskErr } = await supabase().from('tasks').insert(taskRows);
          if (taskErr) throw taskErr;
        }
      }
    } catch (err) {
      await supabase().from('containers').delete().eq('id', body.id);
      const message = err instanceof Error ? err.message : 'Could not save this container’s sections.';
      throw app.httpErrors.internalServerError(message);
    }

    const { data: full, error: refetchErr } = await supabase().from('containers').select(CONTAINER_SELECT).eq('id', body.id).single();
    if (refetchErr) throw app.httpErrors.internalServerError(refetchErr.message);
    return reply.code(201).send({ container: fromContainerRow(full as ContainerRow) });
  });

  // No single requireScreen preHandler here -- which screen(s) this needs
  // depends on which fields the request actually touches (see
  // YARD_ONLY_PATCH_FIELDS above), so the check runs inline once the body
  // is parsed, not before.
  app.patch('/api/v2/containers/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = await parseOr422(patchContainerSchema, request.body, reply);
    if (!body) return;

    const touchesYardOnlyField = Object.keys(body).some((k) => YARD_ONLY_PATCH_FIELDS.includes(k));
    const allowed = touchesYardOnlyField ? userHasScreen(request.user, 'yard') : userHasScreen(request.user, 'live', 'yard');
    if (!allowed) {
      return reply.code(403).send({
        error: 'forbidden',
        message: "You don't have access to this part of the system. Ask an admin to grant it.",
      });
    }

    // The agreed Gate Out rule (gateRules.ts), only while GATE_RULES_ENABLED
    // is on: never twice, and only when IMS shows Stock, Blocked, LEASE,
    // SALE or TRADING. Only reads IMS; fails open if IMS can't be read.
    if (gateRulesEnabled() && body.gateOut) {
      const { data: current, error: currentErr } = await supabase()
        .from('containers')
        .select('type_code, departed_at')
        .eq('id', id)
        .maybeSingle();
      if (currentErr) throw app.httpErrors.internalServerError(currentErr.message);
      if (!current) return reply.code(404).send(notFound('Container'));
      const row = current as { type_code: string; departed_at: string | null };
      if (row.departed_at) {
        return reply.code(409).send({ error: 'gate_rule', message: 'This container is already gated out.' });
      }
      const decision = await checkGate('out', id, row.type_code, request.log);
      if (!decision.allowed) {
        return reply.code(409).send({ error: 'gate_rule', message: decision.reason ?? 'IMS does not allow this gate-out.' });
      }
    }

    // The Delivery Order rule for a gate-out (gateRules.ts): OMS must show a DO
    // issued for the order, unless an Admin overrode it with a written reason.
    // Only for a real form entry, only while GATE_DO_RULES_ENABLED is on. Reads
    // OMS only; fails open when OMS can't say.
    if (gateDoRulesEnabled() && body.gateOut && body.gateOut.source === 'gate-form') {
      const refusal = await doRuleRefusal('out', body.gateOut, { containerId: id, typeCode: null, role: request.user.role }, request.log);
      if (refusal) return reply.code(409).send({ error: 'gate_rule', message: refusal });
    }

    // "Ready" without a photo was only ever a client-side rule (the Mark
    // Ready button), so a direct API call could set readyAt with nothing
    // backing it up. Checked against the *resulting* photos, not just this
    // request's body, since a request can set readyAt alone and rely on
    // readyPhotoUrls that were already saved earlier.
    if (body.readyAt !== undefined && body.readyAt !== null) {
      let photoUrls = body.readyPhotoUrls;
      if (photoUrls === undefined) {
        const { data: existing, error: existingErr } = await supabase().from('containers').select('ready_photo_urls').eq('id', id).maybeSingle();
        if (existingErr) throw app.httpErrors.internalServerError(existingErr.message);
        photoUrls = (existing as { ready_photo_urls: string[] } | null)?.ready_photo_urls ?? [];
      }
      if (photoUrls.length === 0) {
        return reply.code(422).send({ error: 'validation_failed', message: 'A container can only be marked ready with at least one photo attached.' });
      }
    }

    const { data, error } = await supabase()
      .from('containers')
      .update(toDbContainerPatch(body))
      .eq('id', id)
      .select(CONTAINER_SELECT)
      .maybeSingle();
    if (error) throw app.httpErrors.internalServerError(error.message);
    if (!data) return reply.code(404).send(notFound('Container'));
    return reply.send({ container: fromContainerRow(data as ContainerRow) });
  });

  // Removing a container outright is Yard Board's alone, same as editing
  // its type/size/color above -- Live Board's drawer no longer offers it.
  app.delete('/api/v2/containers/:id', { preHandler: requireScreen('yard') }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const { error } = await supabase().from('containers').delete().eq('id', id);
    if (error) throw app.httpErrors.internalServerError(error.message);
    return reply.code(204).send();
  });

  app.patch('/api/v2/containers/:id/tasks/:kind/:key', { preHandler: requireScreen('live', 'yard') }, async (request, reply) => {
    const { id, kind, key } = request.params as { id: string; kind: string; key: string };
    const body = await parseOr422(patchTaskSchema, request.body, reply);
    if (!body) return;

    const { data: section, error: sectionErr } = await supabase()
      .from('sections')
      .select('id')
      .eq('container_id', id)
      .eq('kind', kind)
      .maybeSingle();
    if (sectionErr) throw app.httpErrors.internalServerError(sectionErr.message);
    if (!section) return reply.code(404).send(notFound('Section'));

    const sectionId = (section as { id: string }).id;
    const { error: taskErr } = await supabase().from('tasks').update(toDbTaskPatch(body)).eq('section_id', sectionId).eq('key', key);
    if (taskErr) throw app.httpErrors.internalServerError(taskErr.message);

    // Only a task settling can newly complete a whole TnT clock's group --
    // every other kind of patch (worker assignment, scheduling) can't, so
    // it's skipped for those. Checked (and, inside, recorded) before the
    // refetch below, so a freshly-completed clock's record is already
    // there in this same response.
    if (body.state === 'done' || body.state === 'na') {
      try {
        await recordTntCompletions(sectionId);
      } catch (err) {
        throw app.httpErrors.internalServerError(err instanceof Error ? err.message : 'Could not record turnaround time.');
      }
    }

    const { data: full, error: refetchErr } = await supabase().from('containers').select(CONTAINER_SELECT).eq('id', id).single();
    if (refetchErr) throw app.httpErrors.internalServerError(refetchErr.message);
    return reply.send({ container: fromContainerRow(full as ContainerRow) });
  });

  /** Adds one new task to a container, after Gate-In. The fixed Gate-In
   * builders (ptiTasks/cleaningTasks/repairTasksFor/paintingTasksFor) only
   * ever run once, at registration -- this is the one place work can be
   * added to a container that's already in the yard. */
  app.post('/api/v2/containers/:id/sections/:kind/tasks', { preHandler: requireScreen('live', 'yard') }, async (request, reply) => {
    const { id, kind } = request.params as { id: string; kind: string };
    const body = await parseOr422(addTaskSchema, request.body, reply);
    if (!body) return;

    const { data: existingSection, error: sectionErr } = await supabase()
      .from('sections')
      .select('id')
      .eq('container_id', id)
      .eq('kind', kind)
      .maybeSingle();
    if (sectionErr) throw app.httpErrors.internalServerError(sectionErr.message);

    let section = existingSection;

    if (!section) {
      const { data: newSection, error: insertSectionErr } = await supabase()
        .from('sections')
        .insert({ container_id: id, kind })
        .select('id')
        .single();
      if (insertSectionErr) throw app.httpErrors.internalServerError(insertSectionErr.message);
      section = newSection;
    }

    const { error: taskErr } = await supabase()
      .from('tasks')
      .insert(
        toTaskInsert((section as { id: string }).id, {
          key: body.key,
          label: body.label,
          workerId: body.workerId,
          state: 'pending',
          startedAt: null,
          elapsedSec: 0,
          estHrs: 1,
          site: body.site,
          ownerType: body.ownerType,
          scheduledFor: body.scheduledFor ?? null,
        })
      );
    if (taskErr) throw app.httpErrors.internalServerError(taskErr.message);

    const { data: full, error: refetchErr } = await supabase().from('containers').select(CONTAINER_SELECT).eq('id', id).single();
    if (refetchErr) throw app.httpErrors.internalServerError(refetchErr.message);
    return reply.code(201).send({ container: fromContainerRow(full as ContainerRow) });
  });

  /** Runs a survey (RunSurveyDialog.tsx) on a container — repeatable, direct
   * request: an admin can flag more work any time, even on a container
   * that's already ready, already surveyed, or already has sections with
   * work in progress. Additive only — for a section kind that already
   * exists, only tasks whose key isn't already present get added (so
   * re-flagging Painting when it's already got Primer/1st coat/etc. doesn't
   * duplicate them; a genuinely new repair item, or Painting's own Logo if
   * it wasn't picked the first time, still gets added). A section kind with
   * no existing row yet is created fresh with its full task list, same as
   * the very first survey always worked. `survey_performed_at`/outcome/
   * fields always reflect the latest run, not the first one. Yard-only,
   * same as Delete and the type/size/color edit above: this isn't something
   * Live Board's own drawer offers. */
  app.post('/api/v2/containers/:id/survey', { preHandler: requireScreen('yard') }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = await parseOr422(runSurveySchema, request.body, reply);
    if (!body) return;

    const { data: existing, error: existingErr } = await supabase()
      .from('containers')
      .select('id, sections(id, kind, tasks(key))')
      .eq('id', id)
      .maybeSingle();
    if (existingErr) throw app.httpErrors.internalServerError(existingErr.message);
    if (!existing) return reply.code(404).send(notFound('Container'));
    const existingSections = (existing as { sections: Array<{ id: string; kind: string; tasks: Array<{ key: string }> }> }).sections;

    let addedAnyTask = false;
    for (const s of body.sections) {
      const existingSection = existingSections.find((es) => es.kind === s.kind);
      let sectionId: string;
      let existingKeys: Set<string>;
      if (existingSection) {
        sectionId = existingSection.id;
        existingKeys = new Set(existingSection.tasks.map((t) => t.key));
      } else {
        const { data: newSection, error: insertSectionErr } = await supabase()
          .from('sections')
          .insert({ container_id: id, kind: s.kind })
          .select('id')
          .single();
        if (insertSectionErr) throw app.httpErrors.internalServerError(insertSectionErr.message);
        sectionId = (newSection as { id: string }).id;
        existingKeys = new Set();
      }

      const newTasks = s.tasks.filter((t) => !existingKeys.has(t.key));
      if (newTasks.length > 0) {
        const { error: taskErr } = await supabase()
          .from('tasks')
          .insert(newTasks.map((t) => toTaskInsert(sectionId, t)));
        if (taskErr) throw app.httpErrors.internalServerError(taskErr.message);
        addedAnyTask = true;
      }
    }

    // A re-run that actually adds real, new open work means the container
    // isn't genuinely ready anymore, even if it was marked so before this
    // request — otherwise "Ready to move" would keep showing with fresh
    // unstarted work sitting underneath it. Only cleared when something was
    // actually added; a re-run that flagged nothing new leaves an existing
    // ready state alone.
    const containerUpdate: Record<string, unknown> = {
      survey_performed_at: new Date().toISOString(),
      survey_outcome: body.outcome,
      survey_fields: body.fields,
    };
    if (addedAnyTask) {
      containerUpdate.ready_at = null;
      containerUpdate.ready_photo_urls = [];
    }
    const { error: containerErr } = await supabase().from('containers').update(containerUpdate).eq('id', id);
    if (containerErr) throw app.httpErrors.internalServerError(containerErr.message);

    const { data: full, error: refetchErr } = await supabase().from('containers').select(CONTAINER_SELECT).eq('id', id).single();
    if (refetchErr) throw app.httpErrors.internalServerError(refetchErr.message);
    return reply.send({ container: fromContainerRow(full as ContainerRow) });
  });
}
