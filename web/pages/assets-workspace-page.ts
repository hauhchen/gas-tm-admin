/**
 * @layer admin-pages
 * @responsibility 分會自有與借用設備清冊、批次保管移交與盤點報表工作台（tm.assetsWorkspace）
 * @sideEffects 透過注入之 ApiClient 呼叫 club.asset.* Actions
 * @invariants 會員可唯讀基本清冊；幹部可新增／批次移交（非 SAA 異動由後端自動寫入 WAL 稽核）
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

export function createAssetsWorkspaceRenderer(deps: ClubWebDeps) {
  return (container: HTMLElement, ctx: CustomPageRenderContext): { destroy: () => void } => {
    const root = document.createElement('div');
    const isStaff = isStaffRole(deps.getRole());
    const selectedIds = new Set<string>();
    const outputPre = createStatusPre('點選設備列可批次移交保管人，或產出交接盤點三格式清冊。');

    // 1. 幹部新增設備表單 + 批次移交工具
    if (isStaff && !ctx.readOnlyMode) {
      const { card: addCard, body: addBody } = createCard('新增分會自有／借用設備（SAA 主責，他幹部異動自動留痕）');
      const grid = document.createElement('div');
      grid.setAttribute('data-role', 'form-grid');
      const nameF = createInputField('設備名稱', 'name', { placeholder: '例：Epson 投影機 / LED 計時燈' });
      const catF = createSelectField('設備分類', 'category', [
        { value: 'LAPTOP', label: '筆電 (LAPTOP)' },
        { value: 'PROJECTOR', label: '投影機 (PROJECTOR)' },
        { value: 'TIMER', label: '計時工具 (TIMER)' },
        { value: 'AUDIO', label: '麥克風／音響 (AUDIO)' },
        { value: 'MEETING_KIT', label: '會旗／議事槌 (MEETING_KIT)' },
        { value: 'ACCESSORY', label: '線材／轉接頭 (ACCESSORY)' },
        { value: 'OTHER', label: '其他 (OTHER)' },
      ]);
      const ownF = createSelectField('所有權類型', 'ownershipType', [
        { value: 'CLUB_OWNED', label: '分會添購自有 (CLUB_OWNED)' },
        { value: 'MEMBER_LOANED', label: '會員長期借用 (MEMBER_LOANED)' },
        { value: 'EXTERNAL_LOANED', label: '外部單位借用 (EXTERNAL_LOANED)' },
      ]);
      const ownerMemF = createInputField('借出會員編號 (會員借用必填如 TM-001)', 'ownerMemberId');
      const custMemF = createInputField('目前保管會員編號 (如 TM-001)', 'custodianMemberId');
      const locF = createInputField('存放位置', 'storageLocation', { placeholder: '例：SAA 家中' });
      const noteF = createInputField('異動備註（非 SAA 建議填寫）', 'changeNote');
      grid.append(nameF.wrap, catF.wrap, ownF.wrap, ownerMemF.wrap, custMemF.wrap, locF.wrap, noteF.wrap);

      const bar = document.createElement('div');
      bar.setAttribute('data-role', 'action-buttons');
      bar.append(
        createButton('登記設備', 'btn-primary', () => {
          void deps.apiClient
            .invoke({
              action: 'club.asset.upsert',
              payload: {
                ...(noteF.input.value.trim() ? { changeNote: noteF.input.value.trim() } : {}),
                asset: {
                  name: nameF.input.value.trim(),
                  category: catF.select.value,
                  ownershipType: ownF.select.value,
                  ...(ownerMemF.input.value.trim() ? { ownerMemberId: ownerMemF.input.value.trim() } : {}),
                  ...(custMemF.input.value.trim() ? { custodianMemberId: custMemF.input.value.trim() } : {}),
                  storageLocation: locF.input.value.trim(),
                  bringToRegularMeeting: true,
                },
              },
            })
            .then((res) => {
              outputPre.textContent = res.ok
                ? `已登記設備：${JSON.stringify(res.data, null, 2)}`
                : `登記失敗：${res.error?.message}`;
              if (res.ok) deps.reloadPage();
            });
        })
      );
      addBody.append(grid, bar);
      root.append(addCard);

      // 批次移交卡片
      const { card: trCard, body: trBody } = createCard('批次移交保管人與交接盤點報表');
      const trGrid = document.createElement('div');
      trGrid.setAttribute('data-role', 'form-grid');
      const toMemF = createInputField('接任保管會員編號 (如 TM-002)', 'toCustodianMemberId');
      const toLocF = createInputField('新存放位置', 'storageLocation', { placeholder: '例：新任 SAA 家中' });
      const trNoteF = createInputField('點交備註', 'note', { value: '幹部交接清點移交' });
      trGrid.append(toMemF.wrap, toLocF.wrap, trNoteF.wrap);

      const trBar = document.createElement('div');
      trBar.setAttribute('data-role', 'action-buttons');
      const exportAssetReport = (key: 'markdown' | 'handoverHtml' | 'csv', ext: string, mime: string) => {
        void deps.apiClient.invoke({ action: 'club.asset.report.generate', payload: {} }).then((res) => {
          if (!res.ok || !res.data) {
            outputPre.textContent = `產表失敗：${res.error?.message}`;
            return;
          }
          downloadTextFile(`club-assets.${ext}`, (res.data as Record<string, string>)[key], mime);
          outputPre.textContent = `已下載設備交接清冊 (${ext})！`;
        });
      };
      trBar.append(
        createButton('批次移交已勾選設備', 'btn-primary', () => {
          if (selectedIds.size === 0) {
            outputPre.textContent = '請先於下方設備清冊勾選至少 1 件設備。';
            return;
          }
          void deps.apiClient
            .invoke({
              action: 'club.asset.transferCustody',
              payload: {
                assetIds: Array.from(selectedIds),
                ...(toMemF.input.value.trim() ? { toCustodianMemberId: toMemF.input.value.trim() } : {}),
                storageLocation: toLocF.input.value.trim(),
                note: trNoteF.input.value.trim(),
              },
            })
            .then((res) => {
              outputPre.textContent = res.ok
                ? `批次移交完成（${(res.data as { transferredCount: number }).transferredCount} 件）！`
                : `移交失敗：${res.error?.message}`;
              if (res.ok) deps.reloadPage();
            });
        }),
        createButton('下載盤點 Markdown', 'btn-secondary', () =>
          exportAssetReport('markdown', 'md', 'text/markdown;charset=utf-8')
        ),
        createButton('下載 A4 點交 HTML', 'btn-secondary', () =>
          exportAssetReport('handoverHtml', 'html', 'text/html;charset=utf-8')
        ),
        createButton('下載 CSV', 'btn-secondary', () => exportAssetReport('csv', 'csv', 'text/csv;charset=utf-8'))
      );
      trBody.append(trGrid, trBar);
      root.append(trCard);
    }

    // 2. 設備清冊表格
    const { card: listCard, body: listBody } = createCard('設備與借用資產清冊', `共 ${ctx.rows.length} 件`);
    const rows = ctx.rows.map((r) => {
      const id = String(r.assetId || '');
      const status = String(r.status || '');
      const checkWrap = document.createElement('label');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.disabled = !isStaff || status === 'RETURNED' || status === 'RETIRED';
      cb.addEventListener('change', () => {
        if (cb.checked) selectedIds.add(id);
        else selectedIds.delete(id);
      });
      checkWrap.append(cb, ` ${id}`);
      return [
        checkWrap,
        String(r.name || ''),
        String(r.category || ''),
        String(r.ownershipType || ''),
        status,
        String(r.custodianLabel || r.custodianMemberId || '-'),
        String(r.storageLocation || '-'),
      ];
    });
    listBody.append(createSimpleTable(['編號', '名稱', '分類', '所有權', '狀態', '目前保管人', '存放位置'], rows));
    root.append(listCard);

    if (isStaff) {
      const { card: outCard, body: outBody } = createCard('執行與盤點結果');
      outBody.append(outputPre);
      root.append(outCard);
    }

    container.replaceChildren(root);
    return { destroy: () => container.replaceChildren() };
  };
}
