# ChatMate CRM — Customer WhatsApp Onboarding Guide

This guide helps Vertexia operators and customers connect an independent Meta WhatsApp Business Account (WABA) to **ChatMate CRM**.

## 1. Prerequisites (Meta Requirements)

Before connecting a production number:
1. **Meta Business Portfolio (Business Manager)**: Create and complete **Business Verification** in Meta Business Suite so production messaging limits and template approvals are unlocked.
2. **Meta Developer App**:
   - Type: **Business**
   - Product added: **WhatsApp**
   - Required permissions for production (via **App Review** if onboarding external businesses, or System User token inside the customer's own Business Manager):
     - `whatsapp_business_messaging`
     - `whatsapp_business_management`
3. **Meta Billing**: Add a valid payment method inside **Meta WhatsApp Manager → Billing** for conversation/template charges (paid directly to Meta, separate from ChatMate CRM).
4. **Dedicated Phone Number**: A phone number not currently active on the consumer WhatsApp or WhatsApp Business mobile app.

## 2. Credentials Required in ChatMate CRM (`/settings` → WhatsApp)

Each business workspace enters its own credentials in **Settings → WhatsApp connection**:
- **Phone Number ID**: Numeric ID from Meta Developer Portal → WhatsApp → API Setup.
- **WhatsApp Business Account ID (WABA ID)**: Numeric WABA ID from API Setup.
- **Permanent Access Token**: Generated via a **Meta Business System User** with `whatsapp_business_messaging` and `whatsapp_business_management` assigned to the WABA (never use a 24-hour temporary token for production). Encrypted at rest with `ENCRYPTION_KEY` (AES-256-GCM).
- **Webhook Verify Token**: A custom secret string created by the workspace owner/admin, matching the Verify Token entered in Meta App Dashboard → WhatsApp → Configuration.
- **Two-Step Verification PIN** (optional, 6 digits): Required when registering a production number so Meta routes inbound webhook events to ChatMate CRM. Leave blank for Meta test numbers.

## 3. Webhook Wiring & Verification

1. Copy the **Webhook Callback URL** shown in **Settings → WhatsApp connection** (`https://<production-domain>/api/whatsapp/webhook`).
2. In **Meta App Dashboard → WhatsApp → Configuration → Webhook**:
   - Set **Callback URL** and **Verify Token**.
   - Click **Verify and save**.
   - Subscribe to the **`messages`** webhook field (and `message_template_status_update` if using template sync).
3. Click **Verify with Meta** in ChatMate CRM to confirm the number is registered and subscribed.

## 4. Templates & Messaging Rules

- Create and submit message templates in **Settings → Templates** (or sync existing approved templates from Meta).
- Marketing templates and promotional broadcasts require documented **marketing consent** in ChatMate CRM and automatically exclude opted-out contacts (`STOP`, `UNSUBSCRIBE`, `OPT OUT`).
