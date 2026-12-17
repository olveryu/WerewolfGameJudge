---
name: debug-issue
description: 'Investigate a reported bug, crash, disconnect, state mismatch, performance regression or failing test. Diagnose before proposing a fix. Not for feature design.'
---

# Diagnose a defect

Communicate in Chinese. Treat a bug report as a request for diagnosis first, not permission to edit.

## 1. Establish the failure

Record the expected and observed result, reproduction steps, affected build or SHA, environment and frequency. For room bugs identify the viewer, phase and first divergent event. Ask only for missing facts that change the investigation.

## 2. Trace before instrumenting

Start with the [symptom map](references/first-check-map.md). Follow the actual input through validation, transformation, persistence and presentation. Check boundary values, indexed access and recent changes on that path.

For [state identity, realtime or audio](references/session-link-audio.md), distinguish a rejected command from a delayed snapshot or a locked control. Trace queue events rather than toggling the audio flag.

Use the smallest reproduction only if inspection cannot distinguish causes. Read a failure bundle or trace before logs. If instrumentation is necessary, explain the gap, get permission before editing and follow [diagnostic logging](references/diagnostic-logging.md).

## 3. Stop for confirmation

State the cause in one sentence with evidence. If it is still a hypothesis, identify the missing observation instead of claiming a diagnosis.
Propose the affected files, change, regression risk and check that would prove the fix. That proposal is the initial assessment of a `deliver-change` task, written in its assessment template: the cause, evidence and reproduction are the finding; the fix, its alternative and regression risk are the decision; the proving check is the acceptance condition; rate only the modules on the call path. Wait for its approval before implementing. For diagnosis-only work, stop here.

## 4. Fix and verify

Change the owning layer, not the downstream symptom. Add a focused regression case when appropriate. Remove all temporary instrumentation and search for its prefix to confirm none remains. For room or realtime defects verify the relevant spec under [E2E rules](../../../e2e/AGENTS.md).

Validation, review and delivery follow `deliver-change`. Include the cause and reproduction result in the delivery. Do not describe a workaround or an unavailable reproduction as a verified fix.
