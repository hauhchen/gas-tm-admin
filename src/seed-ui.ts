/**
 * @layer app
 * @responsibility 演講會預設 UI 選單設定（uiConfig）與可編輯雙語 Markdown 分會資訊頁種子（分會介紹、位置、聯絡人、交通方式）
 * @sideEffects 無
 * @invariants 100% 去識別化，絕不含 TM-/GST- 內部代號或個人手機／私密信箱
 */

import type { ClubLayoutCatalog, ClubPagesDoc, ClubUiConfigRecord } from './types';

/** 建立預設 2 組議程版面＋2 組海報版面目錄（供編輯者於「版面設計」管理並於例會選用） */
export function clubBuildDefaultLayoutCatalog(): ClubLayoutCatalog {
  return {
    agendaLayouts: [
      {
        layoutId: 'agenda-edu',
        name: '標準教育版（顯示 Pathways 與目的）',
        description: '完整呈現 Pathways 關卡、演講專案目的、角色總表與計時速查表，適合一般正式例會。',
        themeStyle: 'classic',
        showPathway: true,
        showPurpose: true,
        showThemeHighlight: true,
        showRolesSummary: true,
        showTimerRef: true,
        showPreMeeting: true,
        speechGroupLabel: 'Prepared Speech',
        evalGroupLabel: 'General Evaluation Session',
        footerText: 'Demo Speaking Club • Standard Education Agenda',
      },
      {
        layoutId: 'agenda-theme',
        name: '主題強化版（突出主題與 WOTD）',
        description: '放大當日主題與每日一字視覺區塊，精簡隱藏冗長專案目的，適合主題特別場與來賓體驗。',
        themeStyle: 'theme-focus',
        showPathway: false,
        showPurpose: false,
        showThemeHighlight: true,
        showRolesSummary: true,
        showTimerRef: true,
        showPreMeeting: true,
        speechGroupLabel: '主題演講與分享',
        evalGroupLabel: '講評與回饋環節',
        footerText: 'Demo Speaking Club • Theme Spotlight Edition',
      },
    ],
    posterLayouts: [
      {
        layoutId: 'poster-classic',
        name: '經典雙色海報（海軍藍 × 酒紅金）',
        description: '4:5 經典分會海報，完整呈現講者頭像卡（優先採用個人上傳頭像）、講評員、亮點與功能團隊。',
        themeStyle: 'classic-split',
        showAvatar: true,
        showEvaluator: true,
        showHighlights: true,
        showRolesFooter: true,
        badgeText: 'SPEAKING CLUB',
        ctaText: 'All Guests Welcome! • RSVP via Online Form',
      },
      {
        layoutId: 'poster-theme',
        name: '主題焦點海報（大字主題 × 俐落講者）',
        description: '強調當日主題與宣傳導語，以俐落橫條卡片呈現講者頭像與講題，適合節慶與社群快速推廣。',
        themeStyle: 'theme-hero',
        showAvatar: true,
        showEvaluator: false,
        showHighlights: true,
        showRolesFooter: true,
        badgeText: 'THEME NIGHT',
        ctaText: '歡迎來賓報名體驗・一起練習自信表達！',
      },
    ],
  };
}

/** 建立預設 JSON 驅動之站台標題、頁尾與 2 層式分權選單結構（供會內成員使用） */
export function clubBuildDefaultUiConfig(): ClubUiConfigRecord {
  return {
    siteTitle: '演講會展示分會 · 會內管理系統',
    'siteTitle--en': 'Demo Speaking Club · Member Portal',
    footerCopyright: '© 2026 演講會展示分會',
    'footerCopyright--en': '© 2026 Demo Speaking Club',
    poweredBy: 'gas-core@v1.0.0',
    menuItems: [
      { id: 'home', label: '首頁', 'label--en': 'Home', icon: 'home', type: 'builtin', target: 'home', minRole: 'MEMBER', visible: true, order: 1 },
      {
        id: 'club-info',
        label: '分會資訊',
        'label--en': 'Club Info',
        icon: 'building',
        type: 'group',
        target: 'club-info',
        minRole: 'MEMBER',
        visible: true,
        order: 2,
        children: [
          { id: 'club-about', label: '簡介', 'label--en': 'About', icon: 'file-text', type: 'markdown', target: 'club-about', minRole: 'MEMBER', visible: true, order: 1 },
          { id: 'club-location', label: '地點', 'label--en': 'Location', icon: 'map-pin', type: 'markdown', target: 'club-location', minRole: 'MEMBER', visible: true, order: 2 },
          { id: 'club-contact', label: '聯絡人', 'label--en': 'Contact', icon: 'mail', type: 'markdown', target: 'club-contact', minRole: 'MEMBER', visible: true, order: 3 },
        ],
      },
      {
        id: 'members-group',
        label: '會員資訊',
        'label--en': 'Members',
        icon: 'users',
        type: 'group',
        target: 'members-group',
        minRole: 'MEMBER',
        visible: true,
        order: 3,
        children: [
          { id: 'officers-current', label: '現任幹部', 'label--en': 'Current Officers', icon: 'award', type: 'builtin', target: 'officers-current', minRole: 'MEMBER', visible: true, order: 1 },
          { id: 'officers-past', label: '前任幹部', 'label--en': 'Past Officers', icon: 'history', type: 'builtin', target: 'officers-past', minRole: 'MEMBER', visible: true, order: 2 },
          { id: 'members-list', label: '會員', 'label--en': 'Member Directory', icon: 'user', type: 'builtin', target: 'members-list', minRole: 'MEMBER', visible: true, order: 3 },
        ],
      },
      {
        id: 'events-group',
        label: '例會活動',
        'label--en': 'Events',
        icon: 'calendar',
        type: 'group',
        target: 'events-group',
        minRole: 'MEMBER',
        visible: true,
        order: 4,
        children: [
          { id: 'events-meetings', label: '例會', 'label--en': 'Meetings', icon: 'mic', type: 'builtin', target: 'events-meetings', minRole: 'MEMBER', visible: true, order: 1 },
          { id: 'events-outings', label: '出遊', 'label--en': 'Outings', icon: 'compass', type: 'builtin', target: 'events-outings', minRole: 'MEMBER', visible: true, order: 2 },
        ],
      },
      { id: 'layouts', label: '版面設計', 'label--en': 'Layout Templates', icon: 'layout', type: 'builtin', target: 'layouts', minRole: 'EDITOR', visible: true, order: 5 },
      { id: 'personal-settings', label: '個人設定', 'label--en': 'Personal Settings', icon: 'sliders', type: 'builtin', target: 'personal-settings', minRole: 'MEMBER', visible: true, order: 6 },
      {
        id: 'system-settings',
        label: '系統設定',
        'label--en': 'System Settings',
        icon: 'settings',
        type: 'group',
        target: 'system-settings',
        minRole: 'ADMIN',
        visible: true,
        order: 7,
        children: [
          { id: 'settings-general', label: '系統與字典', 'label--en': 'General & Dicts', icon: 'settings', type: 'builtin', target: 'settings-general', minRole: 'ADMIN', visible: true, order: 1 },
          { id: 'guests', label: '來賓追蹤', 'label--en': 'Guest Vault', icon: 'lock', type: 'builtin', target: 'guests', minRole: 'ADMIN', visible: true, order: 2 },
          { id: 'audit', label: '操作日誌', 'label--en': 'Audit Logs', icon: 'activity', type: 'builtin', target: 'audit', minRole: 'ADMIN', visible: true, order: 3 },
        ],
      },
    ],
  };
}

/** 產生預設可編輯之分會資訊 Markdown 內容（分會介紹、分會位置、聯絡人、交通方式） */
export function clubBuildDefaultPagesDoc(nowIso: string = new Date().toISOString()): ClubPagesDoc {
  return {
    pages: [
      {
        slug: 'club-about',
        title: '分會介紹',
        'title--en': 'About the Club',
        contentMd: [
          '### 歡迎來到演講會展示分會',
          '',
          '我們是一個以 **中英雙語** 進行的友善學習社群，透過結構化的例會流程，陪伴成員循序漸進培養：',
          '',
          '- **備稿演講（Prepared Speeches）**：依 Pathways 系統化教材練習說故事、說服與簡報技巧。',
          '- **即席問答（Table Topics）**：在 1～2 分鐘內訓練臨場反應與邏輯組織。',
          '- **建設性講評（Evaluations）**：以「鼓勵＋具體建議」的回饋文化，讓每次上台都有收穫。',
          '',
          '> 例會時間：每月第 1、3 週二 `19:00 - 21:00`（`18:30` 開放入場交流）。',
        ].join('\n'),
        'contentMd--en': [
          '### Welcome to Demo Speaking Club',
          '',
          'We are a friendly **bilingual speaking and leadership community** offering a supportive, structured environment to grow:',
          '',
          '- **Prepared Speeches**: Follow Pathways projects to sharpen storytelling, persuasion, and presentation skills.',
          '- **Table Topics**: Practice impromptu speaking and structured thinking in 1–2 minutes.',
          '- **Constructive Evaluations**: Receive encouraging, actionable feedback after every stage appearance.',
          '',
          '> Schedule: 1st & 3rd Tuesdays, `19:00 - 21:00` (`18:30` reception & networking).',
        ].join('\n'),
        updatedAt: nowIso,
        updatedBy: 'seed',
      },
      {
        slug: 'club-location',
        title: '分會位置',
        'title--en': 'Club Location',
        contentMd: [
          '### 常駐例會場地',
          '',
          '- **場地名稱**：示範共享教室 A 室（`Demo Learning Room A`）',
          '- **詳細地址**：示範區演講大道 100 號 3 樓',
          '- **空間設備**：投影機、無線麥克風 2 支、白板與講台（容納約 30 人）',
          '- **備用場地**：示範交流空間 2F 包廂（示範區交流路 200 號 2 樓）',
          '',
          '實際場地如遇特殊節慶調整，將以各場次 **例會活動** 公告為準。',
        ].join('\n'),
        'contentMd--en': [
          '### Regular Meeting Venue',
          '',
          '- **Venue**: Demo Learning Room A',
          '- **Address**: 3F, No. 100, Demo Ave., Sample District',
          '- **Equipment**: Projector, 2 wireless microphones, whiteboard, and lectern (capacity ~30)',
          '- **Backup Venue**: Demo Lounge 2F Private Room (2F, No. 200, Exchange Rd.)',
          '',
          'Please check **Meetings & Events** for any special-occasion venue updates.',
        ].join('\n'),
        updatedAt: nowIso,
        updatedBy: 'seed',
      },
      {
        slug: 'club-contact',
        title: '聯絡人',
        'title--en': 'Contact',
        contentMd: [
          '### 分會窗口與洽詢方式',
          '',
          '- **入會與來賓體驗（VPM 會員副會長）**：Chloe ／ 副手 Kevin',
          '- **例會排班與教育訓練（VPE 教育訓練副會長）**：Alex',
          '- **公關與合作洽詢（VPPR 公關副會長）**：Kevin',
          '- **線上報名與官方網站**：[https://demo.speaking-club.example](https://demo.speaking-club.example)',
          '',
          '> 為保護成員隱私，本公開資訊僅列出幹部職稱與官方表單管道，不張貼個人手機與私人信箱。',
        ].join('\n'),
        'contentMd--en': [
          '### Club Officers & Inquiries',
          '',
          '- **Membership & Guest Visits (VPM)**: Chloe / Assistant Kevin',
          '- **Agenda & Education (VPE)**: Alex',
          '- **Public Relations & Partnerships (VPPR)**: Kevin',
          '- **Official Portal & RSVP**: [https://demo.speaking-club.example](https://demo.speaking-club.example)',
          '',
          '> For member privacy, only officer roles and official channels are listed here (no personal phone numbers or private emails).',
        ].join('\n'),
        updatedAt: nowIso,
        updatedBy: 'seed',
      },
      {
        slug: 'club-transport',
        title: '交通方式',
        'title--en': 'Transportation',
        contentMd: [
          '### 大眾運輸與停車資訊',
          '',
          '1. **捷運**：搭乘至「示範站」2 號出口，沿演講大道直行約 **5 分鐘** 即可抵達大樓入口。',
          '2. **公車**：搭乘 101、202 號公車至「演講大道口」站下車，步行 2 分鐘。',
          '3. **自行開車／騎車**：大樓附設地下收費停車場，周邊亦有路邊汽機車停車格。',
          '',
          '抵達 1 樓大廳後，請直接搭乘右側電梯至 **3 樓**，沿現場指引牌進入 A 室報到。',
        ].join('\n'),
        'contentMd--en': [
          '### Getting Here',
          '',
          '1. **MRT / Metro**: Exit 2 at Sample Station, then walk straight along Demo Ave. for **5 minutes**.',
          '2. **Bus**: Routes 101 or 202 to Demo Ave. Intersection stop (2-minute walk).',
          '3. **Parking**: Paid underground parking is available in the building, plus nearby street parking.',
          '',
          'Take the right-side elevator from the 1F lobby to **3F** and follow the signage to Room A.',
        ].join('\n'),
        updatedAt: nowIso,
        updatedBy: 'seed',
      },
    ],
    updatedAt: nowIso,
  };
}
