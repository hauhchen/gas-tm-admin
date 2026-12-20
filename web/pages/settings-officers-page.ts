/**
 * @layer admin-pages
 * @responsibility 分會敏感設定編輯（必填 changeReason）與 7 月幹部任期交接預檢／正式交接工作台（tm.settingsAndOfficers）
 * @sideEffects 透過注入之 ApiClient 呼叫 club.settings.update 與 club.officer.activateTerm
 * @invariants 限 ADMIN（現任會長）或 OWNER 操作；修改分會核心識別必帶 changeReason
 */

import type { CustomPageRenderContext } from 'gas-core/admin-web';
import {
  type ClubWebDeps,
  createButton,
  createCard,
  createInputField,
  createSimpleTable,
  createStatusPre,
} from '../dom-helpers';

export function createSettingsOfficersRenderer(deps: ClubWebDeps) {
  return (container: HTMLElement, ctx: CustomPageRenderContext): { destroy: () => void } => {
    const root = document.createElement('div');
    const bundle = (ctx.rows[0] || {}) as {
      settings?: Record<string, unknown>;
      officers?: { terms?: Array<Record<string, unknown>> };
    };
    const settings = bundle.settings || {};
    const terms = bundle.officers?.terms || [];
    const outputPre = createStatusPre('更新分會設定須填寫變更原因 (changeReason)；7 月交接前建議先執行預檢 (dryRun)。');

    // 1. 分會敏感設定卡片
    const { card: setCard, body: setBody } = createCard('分會敏感識別設定（會長／OWNER 專屬）');
    const grid = document.createElement('div');
    grid.setAttribute('data-role', 'form-grid');
    const codeF = createInputField('分會代號 (如 TATC)', 'clubCode', { value: String(settings.clubCode || '') });
    const idF = createInputField('Toastmasters 分會 ID', 'clubId', { value: String(settings.clubId || '') });
    const nameF = createInputField('分會中文名稱', 'clubName', { value: String(settings.clubName || '') });
    const nameEnF = createInputField('分會英文名稱', 'clubName--en', { value: String(settings['clubName--en'] || '') });
    const yearF = createInputField('創立年份 (如 1998)', 'foundedYear', {
      type: 'number',
      value: settings.foundedYear ? String(settings.foundedYear) : '',
    });
    const reasonF = createInputField('變更原因 (必填 3~200 字)', 'changeReason', {
      placeholder: '例：依總會登錄資料校正分會代號',
    });
    grid.append(codeF.wrap, idF.wrap, nameF.wrap, nameEnF.wrap, yearF.wrap, reasonF.wrap);

    const sBar = document.createElement('div');
    sBar.setAttribute('data-role', 'action-buttons');
    sBar.append(
      createButton(
        '儲存分會設定',
        'btn-primary',
        () => {
          void deps.apiClient
            .invoke({
              action: 'club.settings.update',
              payload: {
                changeReason: reasonF.input.value.trim(),
                patch: {
                  clubCode: codeF.input.value.trim(),
                  clubId: idF.input.value.trim(),
                  clubName: nameF.input.value.trim(),
                  'clubName--en': nameEnF.input.value.trim(),
                  ...(yearF.input.value.trim() ? { foundedYear: Number(yearF.input.value) } : {}),
                },
              },
            })
            .then((res) => {
              outputPre.textContent = res.ok
                ? '分會設定已更新並重建公開視圖！'
                : `更新失敗 (${res.error?.rawCode || res.error?.code}): ${res.error?.message}`;
              if (res.ok) deps.reloadPage();
            });
        },
        ctx.readOnlyMode
      )
    );
    setBody.append(grid, sBar);
    root.append(setCard);

    // 2. 7 月幹部任期與交接閘門卡片
    const { card: offCard, body: offBody } = createCard('幹部任期表與 7 月交接前強制檢核', `共 ${terms.length} 屆`);
    const termRows = terms.map((t) => {
      const termId = String(t.termId || '');
      const status = String(t.status || '');
      const assigns = Array.isArray(t.assignments)
        ? (t.assignments as Array<{ officerRole: string; memberId: string }>)
            .map((a) => `${a.officerRole}:${a.memberId}`)
            .join(', ')
        : '';
      const ops = document.createElement('div');
      ops.setAttribute('data-role', 'action-buttons');
      if (status === 'UPCOMING' && !ctx.readOnlyMode) {
        ops.append(
          createButton('交接前預檢 (dryRun)', 'btn-secondary', () => {
            void deps.apiClient
              .invoke({ action: 'club.officer.activateTerm', payload: { termId, dryRun: true } })
              .then((res) => {
                outputPre.textContent = `交接預檢結果 (${termId})：\n${JSON.stringify(res.data || res.error, null, 2)}`;
              });
          }),
          createButton('正式啟用交接', 'btn-danger', () => {
            void deps.apiClient
              .invoke({ action: 'club.officer.activateTerm', payload: { termId, dryRun: false } })
              .then((res) => {
                outputPre.textContent = res.ok
                  ? `已正式完成 ${termId} 幹部交接與權限轉移！`
                  : `交接遭閘門攔截：${res.error?.message}`;
                if (res.ok) deps.reloadPage();
              });
          })
        );
      }
      return [termId, String(t.label || '-'), status, assigns, ops];
    });
    offBody.append(createSimpleTable(['任期', '屆別', '狀態', '幹部名單', '交接操作'], termRows));
    root.append(offCard);

    const { card: outCard, body: outBody } = createCard('執行與預檢回饋');
    outBody.append(outputPre);
    root.append(outCard);

    container.replaceChildren(root);
    return { destroy: () => container.replaceChildren() };
  };
}
