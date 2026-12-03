import { test, expect, type Page } from "@playwright/test";

/**
 * Symptom chatbot at 360 px, in English and Hindi: the emergency path stops
 * the flow with a tap-to-call 112 and no doctors, and a full booking goes
 * doctor -> time -> who -> summary -> Confirm and pay -> QR ticket.
 * Uses the fake (keyword) model, as tests always do.
 */
const SHOTS = process.env.CHAT_SHOTS_DIR;
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};

async function patientLogin(page: Page, phone: string) {
  await page.goto("/login");
  await page.getByLabel("Mobile number").fill(phone);
  await page.getByRole("button", { name: "Send OTP" }).click();
  await page.getByLabel("Digit 1").click();
  await page.keyboard.type("123456");
  await page.getByRole("button", { name: /Verify/ }).click();
  await expect(page).toHaveURL(/\/patient$/);
}

test("English: emergency stops the flow; a full booking from symptoms to QR ticket", async ({ page }) => {
  await patientLogin(page, "9800000004");

  await test.step("open the chat from Home and accept the notice", async () => {
    await page.getByTestId("chat-entry").click();
    await expect(page).toHaveURL(/\/patient\/chat$/);
    const disclaimer = page.getByTestId("chat-disclaimer");
    await expect(disclaimer).toContainText("This is not medical advice. It only helps you choose a doctor.");
    await expect(disclaimer).toContainText("यह चिकित्सा सलाह नहीं है");
    await expect(page.getByTestId("chat-notice")).toBeVisible();
    await shot(page, "en-01-notice");
    await page.getByRole("button", { name: "Start" }).click();
    await expect(page.getByRole("textbox", { name: "Describe your symptoms" })).toBeFocused();
  });

  await test.step("emergency: tap-to-call 112, no doctor list", async () => {
    await page.getByRole("textbox", { name: "Describe your symptoms" }).fill("my father has chest pain and is sweating");
    await page.keyboard.press("Enter");
    const card = page.getByTestId("emergency-card");
    await expect(card).toContainText("Call 112 or go to the nearest emergency room now.");
    await expect(card.getByRole("link", { name: "Call 112" })).toHaveAttribute("href", "tel:112");
    await expect(page.getByText("Doctors you can book")).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: "Describe your symptoms" })).toHaveCount(0);
    await shot(page, "en-02-emergency");
    await page.getByRole("button", { name: /isn't an emergency/ }).click();
  });

  await test.step("starter phrase -> specialty -> doctors with a why line", async () => {
    await page.getByRole("button", { name: "Itchy skin rash" }).click();
    await expect(page.getByText("a Dermatologist is the right kind of doctor")).toBeVisible();
    await expect(page.getByTestId("why-doctors")).toContainText("verified Dermatologist doctors");
    await expect(page.getByText(/best/i)).toHaveCount(0);
    await shot(page, "en-03-doctors");
  });

  await test.step("doctor -> time -> who -> summary", async () => {
    await page.getByRole("button", { name: /^Choose Dr\. Neha Rao/ }).click();
    await page.getByRole("group", { name: "Free times" }).getByRole("button").first().click();
    await expect(page.getByRole("heading", { name: "Who is this visit for?" })).toBeFocused();
    await page.getByRole("button", { name: "Myself" }).click();
    await page.getByRole("button", { name: "Continue" }).click();
    const summary = page.getByTestId("booking-summary");
    await expect(summary).toContainText("Dr. Neha Rao");
    await expect(summary).toContainText("Full refund if cancelled 2+ hours before your slot");
    await expect(summary).toContainText("You");
    await shot(page, "en-04-summary");
  });

  await test.step("Confirm and pay -> webhook-confirmed QR ticket", async () => {
    await page.getByRole("button", { name: /Confirm and pay/ }).dblclick(); // a double tap books once
    const ticket = page.getByTestId("chat-ticket");
    await expect(ticket).toContainText("Booked! Here is your ticket", { timeout: 30_000 });
    await expect(ticket.getByRole("img", { name: "Check-in QR code" })).toBeVisible();
    await shot(page, "en-05-ticket");
  });

  await test.step("the booking exists exactly once", async () => {
    await page.goto("/patient/appointments");
    await expect(page.getByText("Dr. Neha Rao")).toHaveCount(1);
  });

  await test.step("desktop layout", async () => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/patient/chat");
    await page.getByRole("button", { name: "Toothache" }).click();
    await expect(page.getByText("We don't have that kind of specialist here yet")).toBeVisible();
    await shot(page, "en-06-desktop-fallback");
  });
});

test("Hindi: emergency, self-harm helpline, and a recommendation", async ({ page }) => {
  await patientLogin(page, "9800000007");
  await page.evaluate(() => {
    localStorage.setItem("medora.appearance", JSON.stringify({ theme: "blue", mode: "light", font: "jakarta", size: "md", lang: "hi" }));
  });
  await page.reload();
  await page.getByTestId("chat-entry").click();
  await page.getByRole("button", { name: "शुरू करें" }).click();
  const input = page.getByRole("textbox", { name: "अपने लक्षण बताइए" });

  await test.step("Hindi emergency", async () => {
    await input.fill("पापा को सांस लेने में तकलीफ हो रही है");
    await page.keyboard.press("Enter");
    const card = page.getByTestId("emergency-card");
    await expect(card).toContainText("अभी 112 पर कॉल करें");
    await expect(card.getByRole("link", { name: "112 पर कॉल करें" })).toHaveAttribute("href", "tel:112");
    await shot(page, "hi-01-emergency");
    await page.getByRole("button", { name: /आपातकाल नहीं है/ }).click();
  });

  await test.step("self-harm gets the caring message and helpline", async () => {
    await page.getByRole("textbox", { name: "अपने लक्षण बताइए" }).fill("मैं आत्महत्या के बारे में सोच रहा हूँ");
    await page.keyboard.press("Enter");
    const card = page.getByTestId("self-harm-card");
    await expect(card).toContainText("आपको यह अकेले नहीं झेलना है");
    await expect(card.getByRole("link", { name: /14416/ })).toHaveAttribute("href", "tel:14416");
    await shot(page, "hi-02-self-harm");
    await page.getByRole("button", { name: /आपातकाल नहीं है/ }).click();
  });

  await test.step("Hindi recommendation and doctor list", async () => {
    await page.getByRole("button", { name: "मेरे बच्चे को खांसी है" }).click();
    await expect(page.getByText("बाल रोग विशेषज्ञ को दिखाना सही रहेगा")).toBeVisible();
    await expect(page.getByTestId("why-doctors")).toContainText("ये डॉक्टर क्यों");
    await shot(page, "hi-03-doctors");
  });
});
