import {storeChecks} from "./portal-store";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma as db } from "../../lib/db/prisma";
import {
  saveCatalog,
  changeRetail,
  partnerCatalog,
  menuProducts,
  type CatalogInput,
} from "../../lib/partners/catalog";
import { getAdminCommissionLedger, getPartnerCommissionLedger } from "../../lib/commissions/queries";
import { placeSale } from "../../lib/partners/place-sale";
import { prepareAgencyFee } from "../../lib/payments/agency-fee";
import { partnerEconomics } from "../../lib/partners/money";

async function run() {
  const uri = new URL(process.env.DATABASE_URL!);
  assert.deepEqual(
    [uri.host, uri.pathname, uri.username, process.env.NODE_OPTIONS],
    ["127.0.0.1:55439", "/gvh_affiliate_test", "portal_fixture", "--require=./scripts/tests/portal-offline.cjs"],
  );
  const { id: companyId } = await db.company.create({ data: { name: "Pricing fixture", slug: randomUUID() } });
  function user(role: "PARTNER" | "COMPANY_ADMIN" | "CONSULTANT", tenant = companyId) {
    return db.user.create({
      data: { companyId: tenant, email: randomUUID() + "@example.test", role, authUserId: randomUUID() },
    });
  }
  const admin = await user("COMPANY_ADMIN");
  const foreign = await user(
    "COMPANY_ADMIN",
    (await db.company.create({ data: { name: "Other", slug: randomUUID() } })).id,
  );
  const category = await db.productCategory.create({ data: { companyId, name: "Local", slug: "local" } });
  const createProduct = (sku: string, cost = 6000) =>
    db.product.create({
      data: {
        companyId,
        categoryId: category.id,
        title: "Test " + sku,
        slug: sku,
        sku,
        priceCents: 10500,
        internalCostCents: cost,
        description: "Local only",
      },
    });
  const product = await createProduct("first");
  const other = await createProduct("second");
  const missing = await createProduct("third", 0);
  const code = await db.discount.create({
    data: {
      companyId,
      code: "LOCAL",
      name: "Test",
      discountType: "AMOUNT",
      amountCents: 1000,
      fundingStrategy: "SHARED_POOL",
    },
  });
  async function makePartner(name: string) {
    const actor = await user("PARTNER");
    const partner = await db.partnerProfile.create({ data: { userId: actor.id, companyId, displayName: name } });
    const customer = await db.customer.create({
      data: { companyId, partnerProfileId: partner.id, email: randomUUID() + "@example.test", tags: [] },
    });
    const config: CatalogInput = {
      partnerProfileId: partner.id,
      slug: "partner-" + name.toLowerCase(),
      brandName: "Partner " + name,
      revision: 0,
      status: "ACTIVE",
      model: "COMMISSION",
      poolBps: 2000,
      accent: "",
      support: "",
      personLabel: "",
      partnerType: "",
      states: ["FL"],
      defaultLanguage: "en",
      languages: ["en"],
      discountIds: [],
      products: [product, other].map((p) => ({
        productId: p.id,
        priceCents: 10000,
        baseCents: null,
        floorExtraCents: 100,
        active: true,
      })),
    };
    const sale: Parameters<typeof placeSale>[0] = {
      companyId,
      customerId: customer.id,
      actorUserId: actor.id,
      workspace: "partner",
      partnerProfileId: partner.id,
      managerProfileId: null,
      groupLeaderProfileId: null,
      consultantProfileId: null,
      revision: 1,
      selectedItems: [{ productId: product.id, quantity: 1 }],
      couponCode: "",
      reviewedTotal: 10000,
      pipelineStage: "AWAITING_PAYMENT",
      providerCode: "stripe",
      notes: "",
      paymentWorkflow: "send_invoice",
      shippingAddressData: { state: "FL", country: "US" },
      persistedShippingAddressId: null,
    };
    const read = async () => menuProducts(await partnerCatalog(db, companyId, partner.id), [product, other]);
    return { partner, actor, config, sale, read };
  }
  const [a, b, c] = await Promise.all(["A", "B", "C"].map(makePartner));
  const save = (config: CatalogInput) => saveCatalog(admin.id, config);
  await assert.rejects(save(a.config), /disabled/);
  assert.equal((await a.read())[0].priceCents, 10500);
  process.env.PORTAL_PARTNER_CATALOG = "true";
  await assert.rejects(saveCatalog(foreign.id, a.config), /access/);
  await assert.rejects(saveCatalog(a.actor.id, b.config), /access/);
  await assert.rejects(save({ ...a.config, states: [] }), /incomplete/);
  await assert.rejects(save({ ...a.config, poolBps: null }), /rate/);
  await assert.rejects(save({ ...a.config, poolBps: 10001 }), /fields/);
  await assert.rejects(
    save({ ...a.config, products: [{ ...a.config.products[0], productId: missing.id }] }),
    /price/,
  );
  await assert.rejects(save({ ...a.config, products: [{ ...a.config.products[0], priceCents: 6099 }] }), /price/);
  console.log("PASS pricing flag, role and tenant checks, explicit rates, states, cost and floor");
  a.config.products[0].active = false;
  b.config.model = "WHITE_LABEL";
  b.config.products.forEach((row) => {
    row.baseCents = 7000;
    row.floorExtraCents = 0;
  });
  b.config.discountIds = [code.id];
  await save(a.config);
  await save(b.config);
  await save(c.config);
  assert.equal((await a.read()).length, 1);
  await assert.rejects(placeSale(a.sale), /invalid_products/);
  await assert.rejects(placeSale({ ...c.sale, couponCode: "LOCAL" }), /invalid_discount/);
  await assert.rejects(
    placeSale({ ...c.sale, shippingAddressData: { country: "US", state: "AL" } }),
    /catalog_state/,
  );
  await assert.rejects(placeSale({ ...c.sale, reviewedTotal: 99 }), /catalog_changed/);
  await assert.rejects(placeSale({ ...b.sale, couponCode: "LOCAL" }), /discount_not_applicable/);
  await assert.rejects(placeSale({ ...b.sale, actorUserId: a.actor.id }), /customer_not_assigned/);
  const readSale = (orderId: string) =>
    db.order.findUniqueOrThrow({ where: { id: orderId }, include: { commissionSplits: true, partnerTerms: true } });
  const first = await readSale((await placeSale(b.sale)).order.id);
  assert.deepEqual(
    [first.totalCents, first.grossMarginCents, first.agencyFeeCents, first.commissionPoolCents],
    [10000, 4000, 400, 2700],
  );
  const standard = await readSale((await placeSale(c.sale)).order.id);
  assert.deepEqual([standard.commissionPoolCents, standard.agencyFeeCents], [800, 400]);
  console.log(
    "PASS A disabled, C percentage pool, B white label $100 retail / $70 base / $60 cost / $4 fee / $27 team",
  );
  await assert.rejects(changeRetail(c.actor.id, product.id, 1, 12000), /access/);
  await assert.rejects(changeRetail(b.actor.id, product.id, 1, 9999), /price/);
  await changeRetail(b.actor.id, product.id, 1, 12000);
  await assert.rejects(changeRetail(b.actor.id, product.id, 1, 14000), /conflict/);
  await assert.rejects(placeSale(b.sale), /catalog_changed/);
  assert.equal((await b.read())[0].priceCents, 12000);
  assert.equal((await c.read())[0].priceCents, 10000);
  assert.deepEqual(await readSale(first.id), first);
  const agentUser = await user("CONSULTANT");
  const agent = await db.consultantProfile.create({
    data: {
      companyId,
      partnerProfileId: b.partner.id,
      userId: agentUser.id,
      referralCode: randomUUID(),
      referralSlug: randomUUID(),
      commissionBps: 4000,
    },
  });
  await db.customer.update({ where: { id: b.sale.customerId }, data: { consultantProfileId: agent.id } });
  const next = {
    ...b.sale,
    workspace: "consultant" as const,
    consultantProfileId: agent.id,
    actorUserId: agentUser.id,
    revision: 2,
    reviewedTotal: 12000,
  };
  const raised = await readSale((await placeSale(next)).order.id);
  assert.deepEqual([raised.agencyFeeCents, raised.commissionPoolCents, raised.grossMarginCents], [600, 4500, 6000]);
  assert.deepEqual(Object.fromEntries(raised.commissionSplits.map((s) => [s.participantRole, s.amountCents])), {
    PARTNER: 2700,
    CONSULTANT: 1800,
  });
  assert.ok(raised.commissionSplits.every((s) => s.status === "PENDING"));
  const snapshot = raised.partnerTerms!.snapshot as Record<string, unknown>;
  assert.deepEqual([snapshot.partnerFeeCents, snapshot.companyFeeCents], [500, 100]);
  console.log(
    "PASS $20 increase adds $2 fee once, $45 team pool pays $27 partner and $18 agent, stale price rejected",
  );
  const reduced = await readSale((await placeSale({ ...next, couponCode: "LOCAL", reviewedTotal: 11000 })).order.id);
  assert.deepEqual([reduced.agencyFeeCents, reduced.commissionPoolCents], [500, 3600]);
  await db.$transaction((tx) => prepareAgencyFee(tx, reduced, "pi_local", false));
  const unconfigured = await readSale(reduced.id);
  assert.deepEqual([unconfigured.agencyFeeCents, unconfigured.agencyFeeStatus], [500, "CONFIGURATION_REQUIRED"]);
  assert.equal(await db.agencyFeeTransaction.count({ where: { companyId } }), 0);
  const setting = await db.agencyFeeSetting.create({
    data: { companyId, isEnabled: true, feeBps: 1400, stripeConnectedAccountId: "acct_fixture" },
  });
  const recheck = await readSale((await placeSale(next)).order.id);
  assert.equal(recheck.agencyFeeCents, 600);
  console.log("PASS fixed 10% on new orders even with an old 14% setting");
  for (let i = 0; i < 2; i++) await db.$transaction((tx) => prepareAgencyFee(tx, raised, "pi_raised", false));
  assert.deepEqual(
    (await db.agencyFeeTransaction.findMany({ where: { companyId } })).map((t) => t.amountCents),
    [600],
  );
  await db.agencyFeeSetting.update({ where: { id: setting.id }, data: { feeBps: 1000 } });
  console.log(
    "PASS coupons respect minimum and partner scope, fee persists without transfer, single pending transfer uses locked quote",
  );
  await db.order.update({ where: { id: raised.id }, data: { paymentStatus: "CAPTURED" } });
  const adminRows = await getAdminCommissionLedger(companyId);
  const partnerRows = await getPartnerCommissionLedger({
    id: b.actor.id,
    role: "PARTNER",
    companyId,
    partnerProfile: b.partner,
  });
  assert.equal(adminRows.length, 2);
  assert.ok(adminRows.every((r) => r.grossMarginCents === 6000 && r.agencyFeeCents === 600));
  assert.equal(partnerRows.length, 2);
  assert.ok(partnerRows.every((r) => r.grossMarginCents === 0 && r.agencyFeeCents === 0));
  console.log("PASS internal margin and company fee excluded from partner ledger");
  await storeChecks(agentUser.id,companyId,product.id);
  const d = await makePartner("D");
  await save({ ...d.config, poolBps: 0 });
  const zero = await readSale((await placeSale(d.sale)).order.id);
  assert.deepEqual([zero.commissionPoolCents, zero.agencyFeeCents], [0, 400]);
  await save({ ...b.config, revision: 2, status: "SUSPENDED" });
  await assert.rejects(placeSale({ ...next, revision: 3 }), /catalog_suspended/);
  assert.equal((await b.read()).length, 0);
  assert.deepEqual(await readSale(first.id), first);
  assert.deepEqual(await readSale(standard.id), standard);
  await db.product.update({ where: { id: product.id }, data: { active: false } });
  await assert.rejects(placeSale(c.sale), /invalid_products/);
  for (let x = 0; x <= 200; x++) {
    const m = partnerEconomics(6000 + x, 6000, 6000 + Math.floor(x / 2), 1000, 0);
    assert.equal(m.partnerFee + m.companyFee, m.fee);
    assert.equal(m.pool + m.companyNet + m.fee, m.gross);
  }
  console.log(
    "PASS synthetic D zero commission still earns agency fee, suspension, inactive master and 201 cent reconciliation checks",
  );
}
run().finally(() => db.$disconnect());
