// node modules/fabula-ultima-companion/scripts/battle-director/adapt-keyword.test.mjs
import assert from "node:assert/strict";
import { adaptableTerm, adaptableKeywords, descriptionKeywordTokens, withAdaptedKeyword, withAdaptedKeywordHtml, adaptedKeywordOf } from "./adapt-keyword.js";

assert.deepEqual(adaptableTerm("pierce")?.label, "Pierce");
assert.equal(adaptableTerm("chain 8 volley")?.label, "Chain 8");
assert.equal(adaptableTerm("chain 8 volley")?.keyword, "chain 8 volley");
assert.equal(adaptableTerm("Mana Burn")?.label, "Mana Burn");
assert.equal(adaptableTerm("ignore_resistance"), null);
assert.equal(adaptableTerm("silent"), null);
assert.equal(adaptableTerm("chain {1 + x} separate")?.label, "Chain");
assert.ok(adaptableTerm("pierce").key?.startsWith("JournalEntry."));

const desc = '<p>【<a class="content-link" data-uuid="JournalEntry.Gm3upxgpUVoLSK5u">Multi</a>(2)】 inflicts <a class="content-link" data-uuid="JournalEntry.KYehgac3Pw1fKC9S">Weak</a>, <a class="content-link" data-uuid="JournalEntry.10LjF01NAYNKpRvn">Melee</a></p>';
assert.deepEqual(descriptionKeywordTokens(desc), ["multi"]);
const list = adaptableKeywords(["pierce, crush", "ignore_provoke", "pierce"], desc);
assert.deepEqual(list.map((k) => k.label), ["Pierce", "Crush", "Multi"]);
assert.deepEqual(adaptableKeywords([], ""), []);

const item = { flags: { "fabula-ultima-companion": { adaptedKeyword: { keyword: "pierce", label: "Pierce", key: "JournalEntry.2hNU23YLpCcZCCmf" } } } };
assert.equal(withAdaptedKeyword("", item), "pierce");
assert.equal(withAdaptedKeyword("weighted", item), "weighted, pierce");
assert.equal(withAdaptedKeyword("weighted", {}), "weighted");
assert.match(withAdaptedKeywordHtml("<p>x</p>", item), /data-uuid="JournalEntry.2hNU23YLpCcZCCmf"/);
assert.equal(withAdaptedKeywordHtml("<p>x</p>", null), "<p>x</p>");
assert.equal(adaptedKeywordOf({ flags: { "fabula-ultima-companion": { adaptedKeyword: { keyword: "" } } } }), null);
console.log("adapt-keyword: all OK");
