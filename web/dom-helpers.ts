/**
 * @layer admin-pages
 * @responsibility gas-tm-admin 前端純 DOM 輔助元件（零 innerHTML、零 .style.，統一使用 base.css 語意 data-role）
 * @sideEffects 建立 DOM 節點與觸發 Blob 檔案下載
 * @invariants 絕不寫入 innerHTML 或操作 element.style.*；所有文字皆經 textContent 寫入防 XSS
 */

import type { AdminUserRole, ApiClient } from 'gas-core/admin-web';

export interface ClubWebDeps {
  apiClient: ApiClient;
  getRole: () => AdminUserRole;
  getDictionaries: () => Record<string, Array<{ value: string; label: string }>>;
  reloadPage: () => void;
}

export function isStaffRole(role: AdminUserRole): boolean {
  return role === 'EDITOR' || role === 'ADMIN' || role === 'OWNER';
}

export function createCard(titleText: string, badgeText?: string): { card: HTMLElement; body: HTMLElement } {
  const card = document.createElement('section');
  card.setAttribute('data-role', 'profile-card');

  const head = document.createElement('div');
  head.setAttribute('data-role', 'action-bar');
  const h = document.createElement('h3');
  h.textContent = titleText;
  head.append(h);

  if (badgeText) {
    const badge = document.createElement('span');
    badge.setAttribute('data-role', 'badge');
    badge.setAttribute('data-state', 'active');
    badge.textContent = badgeText;
    head.append(badge);
  }

  const body = document.createElement('div');
  card.append(head, body);
  return { card, body };
}

export function createButton(
  label: string,
  role: 'btn-primary' | 'btn-secondary' | 'btn-danger',
  onClick: () => void,
  disabled = false
): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.setAttribute('data-role', role);
  btn.textContent = label;
  btn.disabled = disabled;
  btn.addEventListener('click', onClick);
  return btn;
}

export function createInputField(
  labelText: string,
  fieldKey: string,
  opts: { type?: string; value?: string; placeholder?: string } = {}
): { wrap: HTMLElement; input: HTMLInputElement } {
  const wrap = document.createElement('div');
  wrap.setAttribute('data-role', 'form-field');
  const label = document.createElement('label');
  label.setAttribute('data-role', 'field-label');
  label.textContent = labelText;
  const input = document.createElement('input');
  input.type = opts.type || 'text';
  input.setAttribute('data-role', 'input');
  input.setAttribute('data-field', fieldKey);
  if (opts.value !== undefined) input.value = opts.value;
  if (opts.placeholder) input.placeholder = opts.placeholder;
  wrap.append(label, input);
  return { wrap, input };
}

export function createSelectField(
  labelText: string,
  fieldKey: string,
  options: Array<{ value: string; label: string }>,
  selectedValue?: string
): { wrap: HTMLElement; select: HTMLSelectElement } {
  const wrap = document.createElement('div');
  wrap.setAttribute('data-role', 'form-field');
  const label = document.createElement('label');
  label.setAttribute('data-role', 'field-label');
  label.textContent = labelText;
  const select = document.createElement('select');
  select.setAttribute('data-role', 'input');
  select.setAttribute('data-field', fieldKey);
  for (const opt of options) {
    const o = document.createElement('option');
    o.value = opt.value;
    o.textContent = opt.label;
    if (opt.value === selectedValue) o.selected = true;
    select.append(o);
  }
  wrap.append(label, select);
  return { wrap, select };
}

export function createSimpleTable(headers: string[], rows: Array<Array<string | Node>>): HTMLElement {
  const wrap = document.createElement('div');
  wrap.setAttribute('data-role', 'data-table-wrap');
  const table = document.createElement('table');
  table.setAttribute('data-role', 'data-table');
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  for (const h of headers) {
    const th = document.createElement('th');
    th.textContent = h;
    hr.append(th);
  }
  thead.append(hr);

  const tbody = document.createElement('tbody');
  for (const row of rows) {
    const tr = document.createElement('tr');
    for (const cell of row) {
      const td = document.createElement('td');
      if (typeof cell === 'string') {
        td.textContent = cell;
      } else {
        td.append(cell);
      }
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(thead, tbody);
  wrap.append(table);
  return wrap;
}

export function createStatusPre(initialText: string): HTMLPreElement {
  const pre = document.createElement('pre');
  pre.setAttribute('data-role', 'md-preview');
  pre.textContent = initialText;
  return pre;
}

export function downloadTextFile(fileName: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}
