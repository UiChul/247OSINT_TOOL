import type { CaseDocument, CaseItem, TaskId } from '../cases.js';
import type { ChatMessage } from '../../llm/index.js';

export const SYSTEM_PROMPT = "You are an analyst who reads raw records about websites. Answer only from the provided documents. Never invent values that are not written in the documents. Reply with one JSON object in the requested format and nothing else.";
export const TEMPLATES: Readonly<Record<TaskId, string>> = {
  ads_own_pubid: `Task: find the Google AdSense publisher IDs that belong to the website {{SITE}} itself.

Background:
- ads.txt lists every seller allowed to sell the site's ad space. Most lines belong to ad exchanges, resellers and ad networks, not to the site owner. Ad networks also list their own accounts on DIRECT lines.
- The site's own ID is one that the site's pages load directly, for example data-ad-client="ca-pub-..." or google_ad_client in the page HTML. An ads.txt line alone does not prove that an ID belongs to the site.
- If no ID in the documents is used by the site itself, return an empty list.

Documents:
{{DOCUMENTS}}

Return JSON in this format:
{"own_pub_ids":[{"value":"pub-0000000000000000","quote":"exact text copied from a document that contains the value"}]}
The value must be written exactly as it appears inside the quote.`,
  whois_pre_privacy: `Task: read the WHOIS history of {{DOMAIN}} and find the registrant details recorded before privacy protection was applied.

For each record, decide its privacy:
- "public": the registrant contact shows the registrant's own name, organization or email.
- "hidden": the registrant contact is a privacy or proxy service, is redacted (for example "REDACTED FOR PRIVACY" or "Data Protected"), or is missing.

Then take the most recent "public" record by its date and copy its registrant name, organization and email. Use null for a field that the record does not show or that belongs to a privacy service. If no record is "public", set record_id and every field to null.

Records (not in date order):
{{DOCUMENTS}}

Return JSON in this format:
{"records":[{"id":"r1","privacy":"public"}],"registrant":{"record_id":"r1","name":{"value":"...","quote":"..."},"org":null,"email":{"value":"...","quote":"..."}}}
Include every record id exactly once. Every quote must be exact text copied from the chosen record, and every value must be written exactly as it appears inside its quote.`,
  privacy_classify: `Task: classify each contact value taken from the WHOIS record of {{DOMAIN}}.

Kinds:
- "operator": belongs to the domain's real registrant.
- "proxy_shared": belongs to a privacy or proxy service and is the same for all of its customers, such as the service name, its postal address, its general email or a generic agent name like "Whois Agent".
- "proxy_customer": issued by a privacy or proxy service but identifies one customer account, such as a customer number. It can link other domains of the same customer.
- "proxy_per_domain": issued by a privacy or proxy service for this domain only, such as a forwarding email alias created for this domain.
- "redacted": a placeholder that hides the value, such as "REDACTED FOR PRIVACY".
- "registrar": belongs to the registrar or reseller, such as its name, abuse contact or address, not to the registrant.

Record:
{{DOCUMENTS}}

Values to classify:
{{ITEMS}}

Return JSON in this format:
{"items":[{"id":"i1","kind":"proxy_shared"}]}
Include every value id exactly once.`,
  parking_classify: `Task: classify archived snapshots of {{DOMAIN}}. The investigated service is described as: {{SITE_HINT}}

States:
- "target_site": the investigated service itself is running (its own content, menus or branding).
- "other_site": a working website that is not the investigated service.
- "parked": a parking or ad landing page, such as a list of sponsored links or a "this domain is parked" notice.
- "for_sale": the domain is offered for sale or auction.
- "unavailable": an error page, an empty page, a suspension notice or a default web server page.

Snapshots:
{{DOCUMENTS}}

Return JSON in this format:
{"documents":[{"id":"d1","state":"parked"}]}
Include every snapshot id exactly once.`,
};

export type Placeholder = 'SITE' | 'DOMAIN' | 'SITE_HINT' | 'DOCUMENTS' | 'ITEMS';
export function fillTemplate(template: string, values: Partial<Record<Placeholder, string>>): string {
  return template.replace(/\{\{(SITE|DOMAIN|SITE_HINT|DOCUMENTS|ITEMS)\}\}/g, (_, key: Placeholder) => {
    const value = values[key];
    if (value === undefined) throw new TypeError('Missing placeholder ' + key);
    return value;
  });
}
export function renderDocuments(docs: readonly CaseDocument[]): string {
  return docs.map(d => `<document id="${d.id}" label="${d.label}">\n${d.text}\n</document>`).join('\n\n');
}
export function renderItems(items: readonly CaseItem[]): string {
  return items.map(i => `- ${i.id} [${i.field}] ${i.value}`).join('\n');
}

export function taskMessages(task: TaskId, values: Partial<Record<Placeholder, string>>): ChatMessage[] {
  return [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: fillTemplate(TEMPLATES[task], values) }];
}
