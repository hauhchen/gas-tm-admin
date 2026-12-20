/**
 * @layer admin-pages
 * @responsibility 一般會員自助個人資料與海報公開授權設定頁面（tm.memberHub）
 * @sideEffects 透過注入之 ApiClient 呼叫 club.profile.updateSelf
 * @invariants 非正式會員 (INACTIVE) 僅唯讀不可自助編輯；嚴禁出現非自助保護欄位
 */

import type { CustomPageRenderContext } from 'gas-core/admin-web';
import {
  type ClubWebDeps,
  createButton,
  createCard,
  createInputField,
  createSelectField,
  createStatusPre,
} from '../dom-helpers';

export function createMemberHubRenderer(deps: ClubWebDeps) {
  return (container: HTMLElement, ctx: CustomPageRenderContext): { destroy: () => void } => {
    const root = document.createElement('div');
    const selfData = (ctx.rows[0] || {}) as {
      member?: Record<string, unknown> | null;
      canEditSelf?: boolean;
      currentOfficerRoles?: string[];
      effectiveScopes?: string[];
    };
    const member = selfData.member;
    const canEdit = Boolean(selfData.canEditSelf) && !ctx.readOnlyMode;
    const statusPre = createStatusPre(
      `當屆幹部身分：${(selfData.currentOfficerRoles || []).join(', ') || '一般會員'}\n可用區塊權限：${(selfData.effectiveScopes || []).join(', ') || '僅個人檢視／自助設定'}`
    );

    const { card, body } = createCard(
      '我的演講會個人資料',
      member ? `${String(member.memberId)} (${String(member.membershipStatus)})` : '系統管理帳號（非名冊會員）'
    );

    if (member) {
      const grid = document.createElement('div');
      grid.setAttribute('data-role', 'form-grid');
      const nickF = createInputField('公開暱稱', 'nickname', { value: String(member.nickname || '') });
      const enF = createInputField('英文姓名', 'nameEn', { value: String(member.nameEn || '') });
      const modeF = createSelectField(
        '公開顯示名稱偏好',
        'publicDisplayNameMode',
        [
          { value: 'nickname', label: '暱稱 (nickname)' },
          { value: 'nameZh', label: '中文姓名 (nameZh)' },
          { value: 'nameEn', label: '英文姓名 (nameEn)' },
        ],
        String(member.publicDisplayNameMode || 'nickname')
      );
      const photoF = createSelectField(
        '是否授權海報公開個人大頭照',
        'allowPublicPhoto',
        [
          { value: 'true', label: '同意公開用於例會海報' },
          { value: 'false', label: '不公開（僅限會內檢視）' },
        ],
        member.allowPublicPhoto ? 'true' : 'false'
      );
      grid.append(nickF.wrap, enF.wrap, modeF.wrap, photoF.wrap);

      const bar = document.createElement('div');
      bar.setAttribute('data-role', 'action-buttons');
      bar.append(
        createButton(
          canEdit ? '儲存個人設定' : '非正式會員／唯讀模式不可編輯',
          'btn-primary',
          () => {
            void deps.apiClient
              .invoke({
                action: 'club.profile.updateSelf',
                payload: {
                  nickname: nickF.input.value.trim(),
                  nameEn: enF.input.value.trim(),
                  publicDisplayNameMode: modeF.select.value,
                  allowPublicPhoto: photoF.select.value === 'true',
                },
              })
              .then((res) => {
                statusPre.textContent = res.ok
                  ? '個人設定已儲存並同步更新公開投影！'
                  : `儲存失敗：${res.error?.message}`;
                if (res.ok) deps.reloadPage();
              });
          },
          !canEdit
        )
      );
      body.append(grid, bar);
    }

    body.append(statusPre);
    root.append(card);
    container.replaceChildren(root);
    return { destroy: () => container.replaceChildren() };
  };
}
