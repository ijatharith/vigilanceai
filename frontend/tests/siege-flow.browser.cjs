const assert = require("node:assert/strict");
const { chromium } = require("playwright");

async function main() {
  const origin = process.env.SIEGE_TEST_ORIGIN;
  const invitation = process.env.SIEGE_TEST_INVITATION;
  assert(origin && invitation, "Set the test origin and supply a disposable admin invitation.");
  const browser = await chromium.launch({ executablePath: process.env.SIEGE_TEST_CHROME, headless: true });
  const errors = [];
  try {
    const analyst = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "no-preference" });
    const reviewer = await browser.newPage({ viewport: { width: 1280, height: 850 }, reducedMotion: "reduce" });
    for (const page of [analyst, reviewer]) page.on("pageerror", err => errors.push(err.message));
    const button = (scope, name) => scope.getByRole("button", { name, exact: true });
    const openPanel = page => page.getByRole("complementary", { name: "Case investigation" });
    const password = "browser check " + Date.now().toString(36);
    const usernameFor = name => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 20) + "-" + Date.now().toString(36);
    async function join(page, name, token) {
      await page.goto(origin + "#" + token);
      await page.getByText("Invited by", { exact: true }).waitFor();
      const username = usernameFor(name);
      await page.getByLabel("Name", { exact: true }).fill(name);
      await page.getByLabel("Username", { exact: true }).fill(username);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByLabel("Confirm password", { exact: true }).fill(password);
      await button(page, "Join workspace").click();
      await button(page, "Sign out").waitFor();
      return username;
    }
    const runLabel = process.env.SIEGE_TEST_LABEL || "Browser verification";
    await join(analyst, runLabel, invitation);
    await button(analyst, "Team & setup").click();
    await button(analyst, "Invite reviewer").click();
    const reviewerInvite = (await analyst.getByLabel("One-time invitation link").inputValue()).split("#")[1];
    const reviewerName = await join(reviewer, runLabel + " reviewer", reviewerInvite);
    await button(reviewer, "Sign out").click();
    await reviewer.getByLabel("Username", { exact: true }).fill(reviewerName);
    await reviewer.getByLabel("Password", { exact: true }).fill(password);
    await button(reviewer, "Sign in").click();
    await button(reviewer, "Sign out").waitFor();

    const demo = analyst.waitForResponse(res => res.url().endsWith("/api/siege/demo") && res.request().method() === "POST");
    await button(analyst, "Add Critical demo case").click();
    const demoResponse = await demo;
    assert.equal(demoResponse.status(), 200);
    const fixture = await demoResponse.json();
    assert.equal(fixture.priority, "Critical");
    assert.equal(fixture.wazuh_severity, "High");
    assert(fixture.synthetic);

    const panel = openPanel(analyst);
    await panel.getByText("Why this case opened").waitFor();
    await panel.getByText("Possible successful access", { exact: true }).waitFor();
    await panel.getByText("Not checked").first().waitFor();
    await analyst.locator(".fortress-label").filter({ hasText: fixture.endpoint_name }).waitFor();
    const pixels = await analyst.locator("canvas").evaluate(canvas => {
      const samples = new Set();
      const ctx = canvas.getContext("2d");
      for (let y = 20; y < canvas.height; y += 40) {
        for (let x = 20; x < canvas.width; x += 40) {
          samples.add(Array.from(ctx.getImageData(x, y, 1, 1).data).join(","));
        }
      }
      return samples.size;
    });
    assert(pixels > 30, "The diorama background should be drawn after a fortress is added.");
    if (process.env.SIEGE_TEST_SCREENSHOT) await analyst.screenshot({ path: process.env.SIEGE_TEST_SCREENSHOT });
    await button(panel, "Claim case").click();
    await button(panel, "Investigate with AI").click();
    await panel.getByLabel("Draft summary").waitFor();
    if (process.env.SIEGE_TEST_EXPECT_NEMOTRON === "true") {
      await panel.getByText(/Nemotron assisted/).waitFor();
    }
    await panel.getByLabel("Draft summary").fill("The analyst reviewed the evidence and verified the scope.");
    await panel.getByLabel("Disposition", { exact: true }).selectOption("possible_compromise");
    await panel.getByLabel("Disposition justification").fill("Repeated SSH failures followed by a matching login for the same account.");
    await panel.getByLabel("Escalation hand-off note").fill("Handed off to the synthetic host owner for session verification.");
    await button(panel, "Save draft").click();
    await button(panel, "Submit for review").click();
    await panel.getByText("Awaiting Review", { exact: true }).waitFor();
    assert.equal(await button(panel, "Approve draft").count(), 0);

    const asset = new RegExp(fixture.endpoint_name + ".*Awaiting Review");
    await reviewer.waitForFunction(() => Array.from(document.querySelectorAll("nav button")).some(button =>
      /Review queue\s+[1-9]/.test(button.textContent)));
    await reviewer.getByRole("button", { name: /^Review queue/ }).click();
    await reviewer.getByRole("button", { name: asset }).first().click();
    const review = openPanel(reviewer);
    await review.getByText("Investigation outcome").waitFor();
    await review.getByText("Possible compromise — escalate").first().waitFor();
    await review.getByText("The analyst reviewed the evidence and verified the scope.", { exact: true }).waitFor();
    await review.getByLabel("Reason").fill("Verified evidence for the same account and endpoint.");
    await button(review, "Approve draft").click();
    await button(review, "Close & resolve").waitFor();
    await review.getByLabel("Reason").fill("Reviewer completed the synthetic exercise.");
    await button(review, "Close & resolve").click();
    await reviewer.getByRole("button", { name: /^Cases\s+\d/ }).click();
    await button(reviewer, "Case history").click();
    await reviewer.getByLabel("Priority", { exact: true }).selectOption("Critical");
    await reviewer.getByRole("button", { name: new RegExp(fixture.endpoint_name + ".*Resolved") }).first().waitFor();
    const confirmed = await reviewer.request.get(origin + "/api/siege/cases/" + fixture.id);
    const confirmedJson = await confirmed.json();
    assert.equal(confirmedJson.status, "Resolved");
    assert.equal(confirmedJson.disposition, "possible_compromise");
    assert.deepEqual(errors, []);
    console.log("Fortress rendered, edited draft persisted, two-person review completed and case archived.");
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
