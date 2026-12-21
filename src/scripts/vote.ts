// Vote form behaviour: draft saving, selection styling, validation, sending.
import { submitVote, newSubmissionId, ApiError, type VotePayload } from './api';
import { keys, getJSON, setItem, removeItem, hasVoted } from './storage';

interface VoteConfig {
  eventId: string;
  lang: string;
  resultsUrl: string;
  questions: { id: string; type: 'single' | 'multi'; required: boolean }[];
  strings: {
    submit: string;
    sending: string;
    tryAgain: string;
    errorRequiredSummary: string;
    submitError: string;
    submitErrorServer: string;
    votingClosed: string;
    rateLimited: string;
  };
}

interface Draft {
  id: string;
  answers: Record<string, string[]>;
  comments: Record<string, string>;
}

const cfg = JSON.parse(document.getElementById('vote-config')!.textContent!) as VoteConfig;
const form = document.querySelector<HTMLFormElement>('#vote-form')!;
const submitBtn = form.querySelector<HTMLButtonElement>('#vote-submit')!;
const submitLabel = submitBtn.querySelector<HTMLElement>('.vote-submit__label')!;
const statusEl = form.querySelector<HTMLElement>('#vote-status')!;
const errorBox = form.querySelector<HTMLElement>('#vote-error')!;
const errorText = errorBox.querySelector<HTMLElement>('p')!;
const draftKey = keys.draft(cfg.eventId);
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

let draftId = getJSON<Draft>(draftKey)?.id ?? newSubmissionId();
let sending = false;

function readForm(): Draft {
  const answers: Record<string, string[]> = {};
  for (const q of cfg.questions) {
    answers[q.id] = [...form.querySelectorAll<HTMLInputElement>(`input[name="${q.id}"]:checked`)].map((i) => i.value);
  }
  const comments: Record<string, string> = {};
  for (const ta of form.querySelectorAll<HTMLTextAreaElement>('textarea[data-comment]')) {
    if (ta.value.trim()) comments[ta.dataset.comment!] = ta.value;
  }
  return { id: draftId, answers, comments };
}

function applyDraft(d: Draft): void {
  for (const q of cfg.questions) {
    const chosen = new Set(d.answers?.[q.id] ?? []);
    for (const input of form.querySelectorAll<HTMLInputElement>(`input[name="${q.id}"]`)) {
      input.checked = chosen.has(input.value);
    }
  }
  for (const ta of form.querySelectorAll<HTMLTextAreaElement>('textarea[data-comment]')) {
    ta.value = d.comments?.[ta.dataset.comment!] ?? '';
  }
}

function syncUi(): void {
  for (const label of form.querySelectorAll<HTMLElement>('.choice')) {
    const input = label.querySelector('input')!;
    label.classList.toggle('is-checked', input.checked);
  }
  for (const btn of form.querySelectorAll<HTMLButtonElement>('[data-clear]')) {
    btn.hidden = !form.querySelector(`input[name="${btn.dataset.clear}"]:checked`);
  }
}

function saveDraft(): void {
  setItem(draftKey, JSON.stringify(readForm()));
}

function setQuestionError(id: string, show: boolean): void {
  const fieldset = form.querySelector<HTMLElement>(`#q-${id}`);
  const err = form.querySelector<HTMLElement>(`#err-${id}`);
  if (!fieldset || !err) return;
  err.hidden = !show;
  fieldset.classList.toggle('has-error', show);
}

function firstMissingRequired(): string | null {
  const answers = readForm().answers;
  for (const q of cfg.questions) {
    if (q.required && !(answers[q.id]?.length)) return q.id;
  }
  return null;
}

function setBusy(busy: boolean, label: string): void {
  sending = busy;
  submitBtn.disabled = busy;
  submitBtn.setAttribute('aria-busy', String(busy));
  submitLabel.textContent = label;
}

// Restore a saved draft (for example after switching language).
const saved = getJSON<Draft>(draftKey);
if (saved) applyDraft(saved);
syncUi();

function showVotedNotice(): void {
  if (hasVoted(cfg.eventId)) document.getElementById('already-voted')?.removeAttribute('hidden');
}
showVotedNotice();

// Coming back with the browser's Back button can restore a page frozen in "Sending…".
window.addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  setBusy(false, cfg.strings.submit);
  statusEl.textContent = '';
  showVotedNotice();
  // Back from the results page: show the "you have already voted" notice, not the bottom of the form.
  if (hasVoted(cfg.eventId)) document.getElementById('already-voted')?.scrollIntoView({ block: 'center' });
});

form.addEventListener('change', () => {
  syncUi();
  saveDraft();
  for (const q of cfg.questions) {
    if (q.required && form.querySelector(`input[name="${q.id}"]:checked`)) setQuestionError(q.id, false);
  }
  if (!firstMissingRequired()) statusEl.textContent = '';
});

form.addEventListener('input', (e) => {
  if (e.target instanceof HTMLTextAreaElement) saveDraft();
});

form.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-clear]');
  if (!btn) return;
  const name = btn.dataset.clear!;
  const inputs = form.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`);
  inputs.forEach((i) => (i.checked = false));
  syncUi();
  saveDraft();
  inputs[0]?.focus();
});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (sending) return;

  const missing = firstMissingRequired();
  if (missing) {
    setQuestionError(missing, true);
    statusEl.textContent = cfg.strings.errorRequiredSummary;
    const fieldset = form.querySelector<HTMLElement>(`#q-${missing}`)!;
    fieldset.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    fieldset.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
    return;
  }

  const draft = readForm();
  const comments: Record<string, string> = {};
  for (const [k, v] of Object.entries(draft.comments)) comments[k] = v.trim();

  const payload: VotePayload = {
    id: draftId,
    eventId: cfg.eventId,
    lang: cfg.lang,
    answers: draft.answers,
    comments,
    website: form.querySelector<HTMLInputElement>('input[name="website"]')?.value ?? '',
  };

  // Save the draft (and with it the submission id) first: if the page is closed or reloaded
  // while sending, the next attempt reuses the same id, so the vote can never be counted twice.
  saveDraft();
  errorBox.hidden = true;
  statusEl.textContent = cfg.strings.sending;
  setBusy(true, cfg.strings.sending);

  try {
    await submitVote(payload);
  } catch (err) {
    // Keep everything the guest typed; let them try again with the same submission id.
    // No reply at all (offline, timeout) → the connection message. A reply with an error → the
    // server's problem, so don't send the guest off to check their internet.
    const code = err instanceof ApiError ? err.code : '';
    errorText.textContent =
      code === 'voting_closed'
        ? cfg.strings.votingClosed
        : code === 'rate_limited'
          ? cfg.strings.rateLimited
          : err instanceof ApiError
            ? cfg.strings.submitErrorServer
            : cfg.strings.submitError;
    setBusy(false, cfg.strings.tryAgain);
    statusEl.textContent = '';
    errorBox.hidden = false;
    errorBox.focus();
    return;
  }

  // Only after the server confirmed success:
  setItem(keys.voted(cfg.eventId), new Date().toISOString());
  setItem(keys.justVoted, '1', 'session');
  removeItem(draftKey);
  draftId = newSubmissionId();
  // Empty the form, so pressing Back on the results page shows a blank form rather than the sent
  // answers with an active Submit button (which would record the same vote a second time).
  form.reset();
  syncUi();
  location.assign(cfg.resultsUrl);
});
