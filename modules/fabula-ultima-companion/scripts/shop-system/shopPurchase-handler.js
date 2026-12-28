// Shop purchases, carried out by the GM.
//
// ShopOpenBackend owns the socket and calls into this class:
//   requestPurchase()  the buyer's client: asks the GM and waits for the answer
//   executePurchase()  the GM's client: checks the sale, moves the item and the Zenit
//   onBuyResult()      the buyer's client: the GM's answer has arrived
//
// shopOpen-bootstrap.js installs one instance as window.FUCompanion.shopPurchase.

import { SHOPOPEN } from "./shopopen-const.js";

const ANSWER_TIMEOUT_MS = 15_000;

/** World actors are in memory, so the sync lookup nearly always finds them. */
function resolveDocument(uuid) {
  const found = typeof fromUuidSync === "function" ? fromUuidSync(uuid) : null;
  return found ?? fromUuid(uuid);
}

/** Read a number from a sheet field, never below zero. */
function readAmount(value) {
  return Math.max(0, Number(value ?? 0));
}

/** What the buyer pays, as a factor on the listed price. */
function priceFactor(buyerActor) {
  const percent = Number(buyerActor.system?.props?.shop_buy_multiplier ?? 100);
  const own = Number.isFinite(percent) && percent > 0 ? percent / 100 : 1;
  // For a Better Future (Merchant): prosperity 10+ in this area halves zenit costs.
  const merchant = globalThis.FUCompanion?.api?.merchant;
  const area = Number(merchant?.zenitFactor?.(game.scenes?.active)) || 1;
  return own * area;
}

export class ShopPurchaseHandler {
  constructor() {
    this._pending = new Map(); // purchaseId -> resolve
  }

  /** The buy button. A GM buys directly, a player asks the GM. */
  async requestPurchase({ shopActorUuid, itemUuid, quantity, buyerActorUuid, requesterUserId }) {
    const order = { shopActorUuid, itemUuid, quantity, buyerActorUuid, requesterUserId };
    if (game.user.isGM) return await this.executePurchase(order);

    const purchaseId = foundry.utils.randomID();
    return new Promise((resolve) => {
      this._pending.set(purchaseId, resolve);

      const message = { type: SHOPOPEN.MSG.BUY_REQ, payload: { purchaseId, ...order } };
      for (const channel of SHOPOPEN.CHANNELS) {
        try { game.socket.emit(channel, message); } catch { /* the other channel still carries it */ }
      }

      setTimeout(() => {
        if (this._pending.delete(purchaseId)) resolve({ ok: false, reason: "timeout" });
      }, ANSWER_TIMEOUT_MS);
    });
  }

  /** GM side: check the sale, then move the item and the Zenit. */
  async executePurchase({ shopActorUuid, itemUuid, quantity, buyerActorUuid, requesterUserId }) {
    try {
      console.log("[ShopPurchase] purchase", { shopActorUuid, itemUuid, quantity, buyerActorUuid });

      const [shopActor, buyerActor, item] = await Promise.all(
        [shopActorUuid, buyerActorUuid, itemUuid].map(resolveDocument)
      );

      if (!shopActor) return { ok: false, reason: "shop_not_found" };
      if (!buyerActor) return { ok: false, reason: "buyer_not_found" };
      if (!item || item.parent?.uuid !== shopActorUuid) {
        console.warn("[ShopPurchase] Item is not in this shop", { itemUuid, shopActorUuid, parentUuid: item?.parent?.uuid });
        return { ok: false, reason: "item_not_found" };
      }

      const qty = Math.max(1, Math.floor(Number(quantity) || 1));
      const stock = readAmount(item.system?.props?.item_quantity);
      if (stock <= 0) return { ok: false, reason: "out_of_stock" };
      if (stock < qty) return { ok: false, reason: "insufficient_stock", available: stock };

      const price = readAmount(item.system?.props?.item_cost);
      const total = price > 0 ? Math.round(price * qty * priceFactor(buyerActor)) : 0;
      const purse = readAmount(buyerActor.system?.props?.zenit);
      if (total > 0 && purse < total) {
        return { ok: false, reason: "insufficient_funds", needed: total, have: purse };
      }

      const transfers = window["oni.ItemTransferCore"];
      if (!transfers) return { ok: false, reason: "transfer_core_missing" };

      const moved = await transfers.transfer({
        mode: "actorToActor",
        itemUuid: item.uuid,
        quantity: qty,
        senderActorUuid: shopActor.uuid,
        receiverActorUuid: buyerActor.uuid,
        requestedByUserId: requesterUserId,
        showTransferCard: true
      });
      if (!moved.ok) return { ok: false, reason: "transfer_failed" };

      if (total > 0) {
        // Two different actors, so both changes can run at once.
        await Promise.all([
          transfers.adjustZenit({ actorUuid: buyerActor.uuid, delta: -total, requestedByUserId: requesterUserId }),
          transfers.adjustZenit({ actorUuid: shopActor.uuid, delta: total, requestedByUserId: requesterUserId })
        ]);
      }

      console.log("[ShopPurchase] sold", { qty, total, itemName: item.name });
      return { ok: true, quantity: qty, totalCost: total, itemName: item.name, buyerZenitAfter: purse - total };
    } catch (err) {
      console.error("[ShopPurchase] purchase failed:", err);
      return { ok: false, reason: "error", message: String(err?.message ?? err) };
    }
  }

  /** Buyer side: hand the GM's answer to the waiting shop window. */
  onBuyResult(payload) {
    const { purchaseId, ...result } = payload ?? {};
    const resolve = purchaseId ? this._pending.get(purchaseId) : null;
    if (!resolve) return;
    this._pending.delete(purchaseId);
    resolve(result);
  }
}
