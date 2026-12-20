/**
 * @layer admin-pages
 * @responsibility 例會、三層議程編譯預覽、狀態流轉與一鍵海報／社群文案工作台（tm.meetingsStudio）
 * @sideEffects 透過注入之 ApiClient 呼叫 club.meeting.* 與 club.promo.* Actions
 * @invariants 嚴禁直接呼叫 fetch/google.script.run；零 innerHTML、零 .style.
 */

import type { CustomPageRenderContext } from 'gas-core/admin-web';
import {
  type ClubWebDeps,
  createButton,
  createCard,
  createInputField,
  createSelectField,
  createSimpleTable,
  createStatusPre,
  downloadTextFile,
  isStaffRole,
} from '../dom-helpers';

export function createMeetingsStudioRenderer(deps: ClubWebDeps) {
  return (container: HTMLElement, ctx: CustomPageRenderContext): { destroy: () => void } => {
    const root = document.createElement('div');
    const isStaff = isStaffRole(deps.getRole());
    const dicts = deps.getDictionaries();
    const previewPre = createStatusPre('點選下方任一場例會之「編譯議程 / 產出宣傳」即可即時預覽三層議程與去識別化海報成品。');

    // 1. VPE／幹部快速套版開會表單
    if (isStaff && !ctx.readOnlyMode) {
      const { card, body } = createCard('套用範本建立新例會（VPE 專責／會長緊急代理）');
      const grid = document.createElement('div');
      grid.setAttribute('data-role', 'form-grid');
      const dateF = createInputField('例會日期 (YYYY-MM-DD)', 'date', {
        type: 'date',
        value: new Date().toISOString().slice(0, 10),
      });
      const noF = createInputField('場次編號 (如 No.161)', 'meetingNo', { value: 'No.161' });
      const themeF = createInputField('例會主題', 'theme', { placeholder: '例：勇敢開口說故事' });
      const tplF = createSelectField(
        '議程範本',
        'templateId',
        dicts.templates || [
          { value: 'tpl-regular', label: '雙週標準例會 (REGULAR)' },
          { value: 'tpl-contest', label: '會內賽 (CONTEST)' },
          { value: 'tpl-induction', label: '歡迎入會 (INDUCTION)' },
          { value: 'tpl-anniversary', label: '分會週年慶 (ANNIVERSARY)' },
        ]
      );
      const venueF = createSelectField('例會場地', 'venueId', [
        { value: '', label: '（使用分會常駐預設場地）' },
        ...(dicts.venues || []),
      ]);
      const proxyF = createInputField('緊急代理原因（非 VPE 會長代理必填）', 'proxyReason');
      grid.append(dateF.wrap, noF.wrap, themeF.wrap, tplF.wrap, venueF.wrap, proxyF.wrap);

      const bar = document.createElement('div');
      bar.setAttribute('data-role', 'action-buttons');
      bar.append(
        createButton('套版建立例會 (DRAFT)', 'btn-primary', () => {
          void deps.apiClient
            .invoke({
              action: 'club.meeting.createFromTemplate',
              payload: {
                date: dateF.input.value.trim(),
                meetingNo: noF.input.value.trim(),
                theme: themeF.input.value.trim(),
                templateId: tplF.select.value,
                ...(venueF.select.value ? { venueId: venueF.select.value } : {}),
                ...(proxyF.input.value.trim() ? { proxyReason: proxyF.input.value.trim() } : {}),
              },
            })
            .then((res) => {
              previewPre.textContent = res.ok
                ? `已建立例會：${JSON.stringify(res.data, null, 2)}`
                : `建立失敗 (${res.error?.rawCode || res.error?.code}): ${res.error?.message}`;
              if (res.ok) deps.reloadPage();
            });
        })
      );
      body.append(grid, bar);
      root.append(card);
    }

    // 2. 例會清單與操作
    const { card: listCard, body: listBody } = createCard('例會清單', `共 ${ctx.rows.length} 場`);
    const tableRows = ctx.rows.map((r) => {
      const mId = String(r.meetingId || '');
      const status = String(r.status || '');
      const ops = document.createElement('div');
      ops.setAttribute('data-role', 'action-buttons');

      ops.append(
        createButton('預覽成品', 'btn-secondary', () => {
          void deps.apiClient.invoke({ action: 'club.promo.renderArtifacts', payload: { meetingId: mId } }).then((res) => {
            if (!res.ok || !res.data) {
              previewPre.textContent = `渲染失敗：${res.error?.message || '未知錯誤'}`;
              return;
            }
            const d = res.data as {
              agendaMarkdown: string;
              agendaHtml: string;
              posterHtml: string;
              socialCopyText: string;
            };
            previewPre.textContent = `=== Markdown 議程 ===\n${d.agendaMarkdown}\n\n=== 社群推廣文案 ===\n${d.socialCopyText}`;
          });
        }),
        createButton('下載 A4 議程', 'btn-secondary', () => {
          void deps.apiClient.invoke({ action: 'club.promo.renderArtifacts', payload: { meetingId: mId } }).then((res) => {
            if (res.ok && res.data) {
              downloadTextFile(
                `agenda-${mId}.html`,
                (res.data as { agendaHtml: string }).agendaHtml,
                'text/html;charset=utf-8'
              );
            }
          });
        }),
        createButton('下載 4:5 海報', 'btn-secondary', () => {
          void deps.apiClient.invoke({ action: 'club.promo.renderArtifacts', payload: { meetingId: mId } }).then((res) => {
            if (res.ok && res.data) {
              downloadTextFile(
                `poster-${mId}.html`,
                (res.data as { posterHtml: string }).posterHtml,
                'text/html;charset=utf-8'
              );
            }
          });
        })
      );

      if (isStaff && !ctx.readOnlyMode && status === 'DRAFT') {
        ops.append(
          createButton('發佈 (PUBLISHED)', 'btn-primary', () => {
            void deps.apiClient
              .invoke({ action: 'club.meeting.setStatus', payload: { meetingId: mId, status: 'PUBLISHED' } })
              .then((res) => {
                previewPre.textContent = res.ok
                  ? `例會 ${mId} 已發佈並同步至公開視圖！`
                  : `發佈失敗：${res.error?.message}`;
                if (res.ok) deps.reloadPage();
              });
          })
        );
      }

      return [
        String(r.date || ''),
        String(r.meetingNo || '-'),
        String(r.theme || ''),
        String(r.meetingType || ''),
        status,
        ops,
      ];
    });
    listBody.append(createSimpleTable(['日期', '場次', '主題', '類型', '狀態', '操作'], tableRows));
    root.append(listCard);

    const { card: outCard, body: outBody } = createCard('即時編譯與操作預覽');
    outBody.append(previewPre);
    root.append(outCard);

    container.replaceChildren(root);
    return { destroy: () => container.replaceChildren() };
  };
}
