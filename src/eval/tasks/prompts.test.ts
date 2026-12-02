import { it, expect } from 'vitest';
import { fillTemplate, buildMessages, renderDocuments, renderItems } from './index.js';
import type { EvalCase } from '../cases.js';
const documents = [{"id":"d1","label":"label d1","text":"{{DOMAIN}} $& $1"},{"id":"d2","label":"label d2","text":"second"}];
const items = [{"id":"i1","field":"registrant name","value":"Whois Agent"},{"id":"i2","field":"number","value":"001"}];
const base = { id: 'case', sensitivity: 'fixture' as const };
const expectedSystem = "You are an analyst who reads raw records about websites. Answer only from the provided documents. Never invent values that are not written in the documents. Reply with one JSON object in the requested format and nothing else.";
it('renders literal document and item values and requires every placeholder', () => {
  expect(renderDocuments(documents)).toBe("<document id=\"d1\" label=\"label d1\">\n{{DOMAIN}} $& $1\n</document>\n\n<document id=\"d2\" label=\"label d2\">\nsecond\n</document>");
  expect(renderItems(items)).toBe("- i1 [registrant name] Whois Agent\n- i2 [number] 001");
  expect(() => fillTemplate('{{SITE}}', {})).toThrow(TypeError);
});
it('preserves the ads_own_pubid prompt verbatim', () => {
  const c: EvalCase = { ...base, task: 'ads_own_pubid', input: { site: "demo.example", documents }, expected: {"own_pub_ids":["pub-0000000000000001"]} };
  const expectedUser = `Task: find the Google AdSense publisher IDs that belong to the website demo.example itself.

Background:
- ads.txt lists every seller allowed to sell the site's ad space. Most lines belong to ad exchanges, resellers and ad networks, not to the site owner. Ad networks also list their own accounts on DIRECT lines.
- The site's own ID is one that the site's pages load directly, for example data-ad-client="ca-pub-..." or google_ad_client in the page HTML. An ads.txt line alone does not prove that an ID belongs to the site.
- If no ID in the documents is used by the site itself, return an empty list.

Documents:
<document id="d1" label="label d1">
{{DOMAIN}} $& $1
</document>

<document id="d2" label="label d2">
second
</document>

Return JSON in this format:
{"own_pub_ids":[{"value":"pub-0000000000000000","quote":"exact text copied from a document that contains the value"}]}
The value must be written exactly as it appears inside the quote.`;
  expect(buildMessages(c)).toEqual([{ role: 'system', content: expectedSystem }, { role: 'user', content: expectedUser }]);
});
it('preserves the whois_pre_privacy prompt verbatim', () => {
  const c: EvalCase = { ...base, task: 'whois_pre_privacy', input: { domain: "demo.example", documents }, expected: {"records":[{"id":"r1","privacy":"public"},{"id":"r2","privacy":"public"},{"id":"r3","privacy":"hidden"},{"id":"r4","privacy":"hidden"}],"registrant":{"record_id":"r2","name":"Jane   Roe","org":"Example Quill","email":"Admin@Alpha.EXAMPLE"}} };
  const expectedUser = `Task: read the WHOIS history of demo.example and find the registrant details recorded before privacy protection was applied.

For each record, decide its privacy:
- "public": the registrant contact shows the registrant's own name, organization or email.
- "hidden": the registrant contact is a privacy or proxy service, is redacted (for example "REDACTED FOR PRIVACY" or "Data Protected"), or is missing.

Then take the most recent "public" record by its date and copy its registrant name, organization and email. Use null for a field that the record does not show or that belongs to a privacy service. If no record is "public", set record_id and every field to null.

Records (not in date order):
<document id="d1" label="label d1">
{{DOMAIN}} $& $1
</document>

<document id="d2" label="label d2">
second
</document>

Return JSON in this format:
{"records":[{"id":"r1","privacy":"public"}],"registrant":{"record_id":"r1","name":{"value":"...","quote":"..."},"org":null,"email":{"value":"...","quote":"..."}}}
Include every record id exactly once. Every quote must be exact text copied from the chosen record, and every value must be written exactly as it appears inside its quote.`;
  expect(buildMessages(c)).toEqual([{ role: 'system', content: expectedSystem }, { role: 'user', content: expectedUser }]);
});
it('preserves the privacy_classify prompt verbatim', () => {
  const c: EvalCase = { ...base, task: 'privacy_classify', input: { domain: "demo.example", items, documents }, expected: {"items":[{"id":"i0","kind":"operator"},{"id":"i1","kind":"proxy_shared"},{"id":"i2","kind":"proxy_shared"},{"id":"i3","kind":"proxy_customer"}]} };
  const expectedUser = `Task: classify each contact value taken from the WHOIS record of demo.example.

Kinds:
- "operator": belongs to the domain's real registrant.
- "proxy_shared": belongs to a privacy or proxy service and is the same for all of its customers, such as the service name, its postal address, its general email or a generic agent name like "Whois Agent".
- "proxy_customer": issued by a privacy or proxy service but identifies one customer account, such as a customer number. It can link other domains of the same customer.
- "proxy_per_domain": issued by a privacy or proxy service for this domain only, such as a forwarding email alias created for this domain.
- "redacted": a placeholder that hides the value, such as "REDACTED FOR PRIVACY".
- "registrar": belongs to the registrar or reseller, such as its name, abuse contact or address, not to the registrant.

Record:
<document id="d1" label="label d1">
{{DOMAIN}} $& $1
</document>

<document id="d2" label="label d2">
second
</document>

Values to classify:
- i1 [registrant name] Whois Agent
- i2 [number] 001

Return JSON in this format:
{"items":[{"id":"i1","kind":"proxy_shared"}]}
Include every value id exactly once.`;
  expect(buildMessages(c)).toEqual([{ role: 'system', content: expectedSystem }, { role: 'user', content: expectedUser }]);
});
it('preserves the parking_classify prompt verbatim', () => {
  const c: EvalCase = { ...base, task: 'parking_classify', input: { domain: "demo.example", site_hint: "catalog", documents }, expected: {"documents":[{"id":"d0","state":"target_site"},{"id":"d1","state":"parked"},{"id":"d2","state":"for_sale"}]} };
  const expectedUser = `Task: classify archived snapshots of demo.example. The investigated service is described as: catalog

States:
- "target_site": the investigated service itself is running (its own content, menus or branding).
- "other_site": a working website that is not the investigated service.
- "parked": a parking or ad landing page, such as a list of sponsored links or a "this domain is parked" notice.
- "for_sale": the domain is offered for sale or auction.
- "unavailable": an error page, an empty page, a suspension notice or a default web server page.

Snapshots:
<document id="d1" label="label d1">
{{DOMAIN}} $& $1
</document>

<document id="d2" label="label d2">
second
</document>

Return JSON in this format:
{"documents":[{"id":"d1","state":"parked"}]}
Include every snapshot id exactly once.`;
  expect(buildMessages(c)).toEqual([{ role: 'system', content: expectedSystem }, { role: 'user', content: expectedUser }]);
});
