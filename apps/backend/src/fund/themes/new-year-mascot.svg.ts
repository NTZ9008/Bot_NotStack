// ==========================================
// 🎆 ORIGINAL CHIBI NEW YEAR MASCOT
// ตัวละคร Chibi หมวกปาร์ตี้ต้นฉบับสำหรับธีม New Year 2027
// รองรับ 4 อารมณ์และท่าทางตามความคืบหน้า: 0-30%, 31-60%, 61-99%, 100%
// หมายเหตุ: ห้ามใส่แท็ก <text> หรือ <filter> ใน SVG เพื่อความเข้ากันได้ 100% กับ @napi-rs/canvas
// ==========================================

export type NewYearMascotStage = 'encouraging' | 'cheerful' | 'excited' | 'celebration';

export function resolveNewYearMascotStage(progressPct: number, isCompleted: boolean): NewYearMascotStage {
    if (isCompleted || progressPct >= 100) return 'celebration';
    if (progressPct >= 61) return 'excited';
    if (progressPct >= 31) return 'cheerful';
    return 'encouraging';
}

export function getNewYearMascotSvg(stage: NewYearMascotStage): string {
    const eyesAndMouth =
        stage === 'celebration'
            ? `
            <!-- Joyful celebration curved eyes -->
            <path d="M97 110 Q107 98 117 110" fill="none" stroke="#3B241A" stroke-width="4.2" stroke-linecap="round"/>
            <path d="M143 110 Q153 98 163 110" fill="none" stroke="#3B241A" stroke-width="4.2" stroke-linecap="round"/>
            <path d="M121 124 Q130 137 139 124 Z" fill="#E0487F" stroke="#3B241A" stroke-width="2" stroke-linejoin="round"/>`
            : stage === 'excited'
              ? `
            <!-- Sparkly excited eyes -->
            <circle cx="107" cy="109" r="9.5" fill="#2A1D17"/>
            <circle cx="153" cy="109" r="9.5" fill="#2A1D17"/>
            <circle cx="107" cy="111" r="6" fill="#3B1B73"/>
            <circle cx="153" cy="111" r="6" fill="#3B1B73"/>
            <circle cx="110" cy="105" r="3.6" fill="#FFFDF7"/>
            <circle cx="156" cy="105" r="3.6" fill="#FFFDF7"/>
            <circle cx="103" cy="114" r="1.8" fill="#FFD166"/>
            <circle cx="149" cy="114" r="1.8" fill="#FFD166"/>
            <path d="M97 95 Q107 89 117 95" fill="none" stroke="#5A3324" stroke-width="2.3" stroke-linecap="round"/>
            <path d="M143 95 Q153 89 163 95" fill="none" stroke="#5A3324" stroke-width="2.3" stroke-linecap="round"/>
            <path d="M123 125 Q130 135 137 125 Z" fill="#E06D70" stroke="#3B241A" stroke-width="2" stroke-linejoin="round"/>`
              : stage === 'cheerful'
                ? `
            <!-- Cheerful festive eyes -->
            <circle cx="107" cy="110" r="8.8" fill="#2A1D17"/>
            <circle cx="153" cy="110" r="8.8" fill="#2A1D17"/>
            <circle cx="110" cy="106" r="3.2" fill="#FFFDF7"/>
            <circle cx="156" cy="106" r="3.2" fill="#FFFDF7"/>
            <circle cx="104" cy="113" r="1.7" fill="#FFFDF7" opacity="0.85"/>
            <circle cx="150" cy="113" r="1.7" fill="#FFFDF7" opacity="0.85"/>
            <path d="M98 96 Q107 92 116 96" fill="none" stroke="#5A3324" stroke-width="2.2" stroke-linecap="round"/>
            <path d="M144 96 Q153 92 162 96" fill="none" stroke="#5A3324" stroke-width="2.2" stroke-linecap="round"/>
            <path d="M123 125 Q130 131 137 125" fill="none" stroke="#3B241A" stroke-width="2.4" stroke-linecap="round"/>`
                : `
            <!-- Encouraging gentle eyes -->
            <circle cx="107" cy="110" r="8.5" fill="#2A1D17"/>
            <circle cx="153" cy="110" r="8.5" fill="#2A1D17"/>
            <circle cx="110" cy="106" r="3" fill="#FFFDF7"/>
            <circle cx="156" cy="106" r="3" fill="#FFFDF7"/>
            <path d="M98 95 L116 98" fill="none" stroke="#5A3324" stroke-width="2.2" stroke-linecap="round"/>
            <path d="M162 95 L144 98" fill="none" stroke="#5A3324" stroke-width="2.2" stroke-linecap="round"/>
            <path d="M125 125 Q130 129 135 125" fill="none" stroke="#3B241A" stroke-width="2.3" stroke-linecap="round"/>`;

    const armsAndProps =
        stage === 'celebration'
            ? `
            <!-- Both arms raised in celebration -->
            <path d="M96 154 Q74 134 72 114" fill="none" stroke="#6D28D9" stroke-width="13" stroke-linecap="round"/>
            <circle cx="71" cy="111" r="6.5" fill="#FFE6D8" stroke="#3B241A" stroke-width="1.8"/>
            <path d="M164 154 Q186 134 188 114" fill="none" stroke="#6D28D9" stroke-width="13" stroke-linecap="round"/>
            <circle cx="189" cy="111" r="6.5" fill="#FFE6D8" stroke="#3B241A" stroke-width="1.8"/>

            <!-- Wrapped gifts at feet -->
            <rect x="34" y="190" width="34" height="28" rx="5" fill="#E0487F" stroke="#3B241A" stroke-width="2"/>
            <rect x="48" y="190" width="6" height="28" fill="#FFD166"/>
            <rect x="34" y="201" width="34" height="6" fill="#FFD166"/>
            <circle cx="47" cy="187" r="4" fill="#FFD166"/>
            <circle cx="55" cy="187" r="4" fill="#FFD166"/>

            <rect x="192" y="194" width="30" height="24" rx="5" fill="#6D28D9" stroke="#3B241A" stroke-width="2"/>
            <rect x="204" y="194" width="6" height="24" fill="#E0487F"/>
            <rect x="192" y="203" width="30" height="5" fill="#E0487F"/>
            <circle cx="204" cy="191" r="3.5" fill="#E0487F"/>
            <circle cx="210" cy="191" r="3.5" fill="#E0487F"/>

            <!-- Festive confetti & golden stars -->
            <path d="M46 70 L50 80 L60 84 L50 88 L46 98 L42 88 L32 84 L42 80 Z" fill="#FFD166"/>
            <path d="M214 66 L218 76 L228 80 L218 84 L214 94 L210 84 L200 80 L210 76 Z" fill="#FFD166"/>
            <circle cx="58" cy="134" r="4" fill="#E0487F"/>
            <circle cx="204" cy="136" r="4" fill="#9BE7F5"/>
            <rect x="74" y="54" width="7" height="4" rx="2" transform="rotate(28 74 54)" fill="#E0487F"/>
            <rect x="184" y="50" width="7" height="4" rx="2" transform="rotate(-24 184 50)" fill="#9BE7F5"/>`
            : stage === 'excited'
              ? `
            <!-- Left cheerful wave, right holding glowing golden star -->
            <path d="M96 156 Q78 144 76 128" fill="none" stroke="#6D28D9" stroke-width="13" stroke-linecap="round"/>
            <circle cx="75" cy="125" r="6.5" fill="#FFE6D8" stroke="#3B241A" stroke-width="1.8"/>
            <path d="M164 156 Q182 146 190 130" fill="none" stroke="#6D28D9" stroke-width="13" stroke-linecap="round"/>
            <circle cx="192" cy="127" r="6.5" fill="#FFE6D8" stroke="#3B241A" stroke-width="1.8"/>
            <!-- Golden star -->
            <circle cx="202" cy="108" r="24" fill="#FFD166" opacity="0.22"/>
            <polygon points="202,86 208,100 223,101 211,111 215,126 202,117 189,126 193,111 181,101 196,100" fill="url(#goldStar)" stroke="#8A641E" stroke-width="2" stroke-linejoin="round"/>
            <circle cx="54" cy="96" r="3.5" fill="#FFD166"/>`
              : stage === 'cheerful'
                ? `
            <!-- Left friendly wave, right holding a lit sparkler -->
            <path d="M96 156 Q78 148 76 134" fill="none" stroke="#6D28D9" stroke-width="13" stroke-linecap="round"/>
            <circle cx="75" cy="131" r="6.5" fill="#FFE6D8" stroke="#3B241A" stroke-width="1.8"/>
            <path d="M164 156 Q182 152 190 142" fill="none" stroke="#6D28D9" stroke-width="13" stroke-linecap="round"/>
            <line x1="193" y1="138" x2="206" y2="104" stroke="#BDB2DA" stroke-width="3" stroke-linecap="round"/>
            <circle cx="192" cy="140" r="6.5" fill="#FFE6D8" stroke="#3B241A" stroke-width="1.8"/>
            <circle cx="207" cy="100" r="22" fill="#FFD166" opacity="0.25"/>
            <path d="M207 80 V120 M187 100 H227 M193 86 L221 114 M221 86 L193 114" stroke="#FFD166" stroke-width="2.6" stroke-linecap="round"/>
            <circle cx="207" cy="100" r="5" fill="#FFFDF7"/>`
                : `
            <!-- Cheering pose holding small gift box -->
            <path d="M96 156 Q78 142 78 124" fill="none" stroke="#6D28D9" stroke-width="13" stroke-linecap="round"/>
            <circle cx="78" cy="121" r="6.5" fill="#FFE6D8" stroke="#3B241A" stroke-width="1.8"/>
            <path d="M164 156 Q180 164 188 156" fill="none" stroke="#6D28D9" stroke-width="13" stroke-linecap="round"/>
            <!-- Small festive gift held cleanly on right -->
            <rect x="180" y="144" width="32" height="28" rx="5" fill="#E0487F" stroke="#3B241A" stroke-width="2"/>
            <rect x="193" y="144" width="6" height="28" fill="#FFD166"/>
            <rect x="180" y="155" width="32" height="5" fill="#FFD166"/>
            <circle cx="192" cy="141" r="3.5" fill="#FFD166"/>
            <circle cx="200" cy="141" r="3.5" fill="#FFD166"/>
            <circle cx="186" cy="156" r="5.5" fill="#FFE6D8" stroke="#3B241A" stroke-width="1.6"/>`;

    return `<svg xmlns="http://www.w3.org/2000/svg" width="260" height="260" viewBox="0 0 260 260">
  <defs>
    <radialGradient id="partyGlow" cx="50%" cy="48%" r="50%">
      <stop offset="0%" stop-color="#9BE7F5" stop-opacity="0.32"/>
      <stop offset="60%" stop-color="#FFD166" stop-opacity="0.12"/>
      <stop offset="100%" stop-color="#120A26" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="pinkHat" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#F472B6"/>
      <stop offset="100%" stop-color="#B02A63"/>
    </linearGradient>
    <linearGradient id="jacket" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#7C3AED"/>
      <stop offset="100%" stop-color="#3B1B73"/>
    </linearGradient>
    <linearGradient id="goldStar" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#FFF1C2"/>
      <stop offset="55%" stop-color="#FFD166"/>
      <stop offset="100%" stop-color="#D9862B"/>
    </linearGradient>
  </defs>

  <!-- Glow behind mascot -->
  <circle cx="130" cy="130" r="115" fill="url(#partyGlow)"/>

  <!-- Confetti-covered floor -->
  <ellipse cx="130" cy="220" rx="84" ry="15" fill="#3B1B73"/>
  <circle cx="72" cy="219" r="3" fill="#FFD166"/>
  <circle cx="92" cy="227" r="2.5" fill="#9BE7F5"/>
  <circle cx="168" cy="227" r="3" fill="#E0487F"/>
  <circle cx="188" cy="218" r="2.5" fill="#FFD166"/>

  <!-- Back chestnut hair -->
  <circle cx="130" cy="104" r="46" fill="#7D4C36" stroke="#3B241A" stroke-width="2.2"/>

  <!-- Shoes & legs -->
  <rect x="110" y="192" width="12" height="19" rx="5" fill="#FFE6D8"/>
  <rect x="138" y="192" width="12" height="19" rx="5" fill="#FFE6D8"/>
  <rect x="106" y="205" width="20" height="15" rx="6" fill="#E0487F" stroke="#3B241A" stroke-width="2"/>
  <rect x="134" y="205" width="20" height="15" rx="6" fill="#E0487F" stroke="#3B241A" stroke-width="2"/>
  <rect x="106" y="204" width="20" height="5" rx="2" fill="#F1E9FF"/>
  <rect x="134" y="204" width="20" height="5" rx="2" fill="#F1E9FF"/>

  <!-- Purple party jacket with gold buttons -->
  <path d="M98 148 L162 148 L172 196 Q156 202 144 195 Q130 203 116 195 Q104 202 88 196 Z" fill="url(#jacket)" stroke="#3B241A" stroke-width="2.2" stroke-linejoin="round"/>
  <circle cx="130" cy="166" r="3" fill="#FFD166"/>
  <circle cx="130" cy="179" r="3" fill="#FFD166"/>

  <!-- Pink scarf + collar -->
  <path d="M100 143 Q130 158 160 143 L154 156 Q130 166 106 156 Z" fill="#E0487F" stroke="#3B241A" stroke-width="2" stroke-linejoin="round"/>
  <rect x="114" y="150" width="11" height="20" rx="4" fill="#E0487F" stroke="#3B241A" stroke-width="1.8"/>
  <line x1="115" y1="160" x2="124" y2="160" stroke="#F1E9FF" stroke-width="2.5"/>

  ${armsAndProps}

  <!-- Ears -->
  <circle cx="89" cy="110" r="8" fill="#FFE6D8" stroke="#3B241A" stroke-width="2"/>
  <circle cx="171" cy="110" r="8" fill="#FFE6D8" stroke="#3B241A" stroke-width="2"/>

  <!-- Face -->
  <ellipse cx="130" cy="107" rx="41" ry="37" fill="#FFE8DC" stroke="#3B241A" stroke-width="2.2"/>
  <ellipse cx="99" cy="118" rx="7" ry="4" fill="#F29C9F" opacity="0.7"/>
  <ellipse cx="161" cy="118" rx="7" ry="4" fill="#F29C9F" opacity="0.7"/>

  ${eyesAndMouth}

  <!-- Chestnut bangs -->
  <path d="M88 94 Q97 66 130 65 Q163 66 172 94 Q158 80 146 90 Q130 77 114 90 Q102 80 88 94 Z" fill="#7D4C36" stroke="#3B241A" stroke-width="2" stroke-linejoin="round"/>

  <!-- Striped party hat with gold pom-pom -->
  <path d="M100 72 L133 14 L162 72 Q131 82 100 72 Z" fill="url(#pinkHat)" stroke="#3B241A" stroke-width="2.2" stroke-linejoin="round"/>
  <path d="M121 35 L144 36 L149 46 L115 45 Z" fill="#FFD166"/>
  <path d="M108 58 L155 59 L160 68 Q131 76 102 68 Z" fill="#FFD166"/>
  <circle cx="133" cy="15" r="9" fill="#FFFDF7" stroke="#3B241A" stroke-width="2"/>
</svg>`;
}
