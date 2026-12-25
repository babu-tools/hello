export type VoiceItem = { id: number; name: string; unit_name: string; units_per_case: number; warehouse_units: number; supplier_id: number | null };
export type WithdrawalDraft = { key: string; spokenName: string; itemId: number | null; cases: number; loose: number; issue: string };
export function normalizeName(s: string) {
  return s.normalize("NFKC").toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/醤油/g, "しょうゆ").replace(/味噌/g, "みそ").replace(/烏龍/g, "うーろん").replace(/ウーロン/g, "うーろん").replace(/[\s・ー]/g, "");
}
function number(s: string): number {
  if (/^\d+$/.test(s)) return Number(s);
  const digits: Record<string, number> = { "〇":0,"零":0,"一":1,"二":2,"三":3,"四":4,"五":5,"六":6,"七":7,"八":8,"九":9 };
  let total = 0, current = 0;
  for (const c of s) { if (c in digits) current = digits[c]; else { total += (current || 1) * ({ "十":10,"百":100,"千":1000 }[c] || 0); current = 0; } }
  return total + current;
}
function trimName(s: string) { return s.replace(/^[\s、,。と及び]+/, "").replace(/(?:を|は|が|の)\s*$/, "").trim(); }
export function parseWithdrawal(text: string, items: VoiceItem[]): WithdrawalDraft[] {
  const input = text.normalize("NFKC").replace(/(?:を)?(?:引き出して|引き出す|持ち出して|持ち出す|出してください|出して|お願いします|ください)[。.!！\s]*$/, "").trim();
  if (!input) return [];
  const unitNames = [...new Set(["ケース", "ケ-ス", "バラ", "個", "本", "袋", "缶", "枚", "箱", "パック", ...items.map(i => i.unit_name)])].sort((a,b)=>b.length-a.length);
  const escaped = unitNames.map(u=>u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const quantity = new RegExp("(-?[0-9]+(?:\\.[0-9]+)?|[〇零一二三四五六七八九十百千]+)\\s*(" + escaped + ")", "g");
  const tokens = [...input.matchAll(quantity)];
  const drafts: WithdrawalDraft[] = [];
  let end = 0;
  function make(name: string): WithdrawalDraft {
    const exact = items.filter(i => normalizeName(i.name) === normalizeName(name));
    return { key: crypto.randomUUID(), spokenName: name, itemId: exact.length === 1 ? exact[0].id : null, cases: 0, loose: 0, issue: exact.length > 1 ? "同名の品目があります。発注元を確認して選んでください。" : exact.length ? "" : "品目を選んでください。" };
  }
  for (const token of tokens) {
    const name = trimName(input.slice(end, token.index));
    let draft = drafts.at(-1);
    if (name || !draft) { draft = make(name || "品目名が不明"); drafts.push(draft); }
    const n = /^[\d.-]+$/.test(token[1]) ? Number(token[1]) : number(token[1]);
    const unit = token[2];
    const item = items.find(i => i.id === draft!.itemId);
    if (!Number.isSafeInteger(n) || n < 0 || n > 1000000) draft!.issue = "数量を確認してください。";
    else if (unit === "ケース" || unit === "ケ-ス") draft!.cases += n;
    else { draft!.loose += n; if (item && unit !== item.unit_name && unit !== "バラ") draft!.issue = `単位「${unit}」を確認してください。登録単位は「${item.unit_name}」です。`; }
    end = token.index! + token[0].length;
  }
  const tail = trimName(input.slice(end));
  if (tail || !tokens.length) drafts.push({ ...make(tail || input), issue: "品目と数量・単位を確認してください。" });
  for (const draft of drafts) {
    const item = items.find(i => i.id === draft.itemId);
    if (item && !draft.issue && Number.isSafeInteger(draft.loose) && draft.loose >= item.units_per_case) {
      draft.cases += Math.floor(draft.loose / item.units_per_case);
      draft.loose %= item.units_per_case;
    }
  }
  return drafts;
}
