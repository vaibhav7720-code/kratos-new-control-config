-- ============================================================
--  Seed data — controls and rules
--  Run AFTER bootstrap.sql
--
--  psql -h HOST -U USER -d YOUR_BACKEND_DB -f seed.sql
-- ============================================================


-- ── Controls ──────────────────────────────────────────────────

INSERT INTO rules.controls (control_id, control_name, control_description) VALUES

('C001', 'Customer Identity Completeness',
 'Validates that customer identity fields are fully populated, correctly formatted, and conform to permitted values.'),

('C002', 'Product & Capacity Compliance',
 'Confirms that product category codes, participant type codes, and account flag fields conform to the approved set of permitted values.'),

('C003', 'Referential Integrity',
 'Checks that all foreign key relationships between files hold — no orphaned records, no duplicate presence across files, and all participant IDs trace back to a valid customer.')

ON CONFLICT (control_id) DO NOTHING;


-- ── Rules ─────────────────────────────────────────────────────

INSERT INTO rules.rules (
    rule_id,
    control_id,
    rule_description,
    inferred_data_source,
    inferred_applicable_fields,
    permitted_values
) VALUES

-- ── C001 — Customer Identity Completeness ────────────────────

('R001', 'C001',
 'The system must reject any record where CS_Unique_ID is blank, non-alphanumeric, or contains leading/trailing whitespace. Fields must not be padded with leading or trailing spaces or zeros.',
 'CRM',
 ARRAY['CS_Unique_ID'],
 NULL),

('R002', 'C001',
 'CS_Govt_ID_Type must contain one of the permitted government ID type codes. Any value outside the allowed set must be rejected.',
 'CRM',
 ARRAY['CS_Govt_ID_Type'],
 ARRAY['SSN', 'TIN', 'DL', 'ML', 'PPT', 'AID', 'OTH']),

('R003', 'C001',
 'CS_Security_Pledge_Flag must be Y or N. This field is mandatory; null values are not permitted.',
 'CRM',
 ARRAY['CS_Security_Pledge_Flag'],
 ARRAY['Y', 'N']),


-- ── C002 — Product & Capacity Compliance ─────────────────────

('R004', 'C002',
 'DP_Prod_Cat must contain one of the approved product category codes. A null value is permitted only for credit card credit balance records; all other records must carry a non-null code.',
 'Core Banking System',
 ARRAY['DP_Prod_Cat'],
 ARRAY['DDA', 'NOW', 'MMA', 'SAV', 'CDS']),

('R005', 'C002',
 'AP_Participant_Type in the Account Participant File must be one of the approved participant type codes, or null. Any value not in the permitted set must be rejected.',
 'Account Participant File',
 ARRAY['AP_Participant_Type'],
 ARRAY['OC', 'BEN', 'BHR', 'MOR', 'EPP']),

('R006', 'C002',
 'DP_Prepaid_Account_Flag must be Y if the account is a prepaid account, or N otherwise. The field is mandatory; null or any value other than Y or N is non-compliant.',
 'Pending File',
 ARRAY['DP_Prepaid_Account_Flag'],
 ARRAY['Y', 'N']),


-- ── C003 — Referential Integrity ─────────────────────────────

('R007', 'C003',
 'Every account in the Account File must link to exactly one record in the Customer File via CS_Unique_ID. Orphaned Account File records with no matching customer must be blocked.',
 'Account File',
 ARRAY['CS_Unique_ID', 'DP_Acct_Identifier'],
 NULL),

('R008', 'C003',
 'The system must reject any Account Participant File record where AP_Participant_ID is blank. Where the participant is an existing customer, AP_Participant_ID must match a CS_Unique_ID present in the Customer File.',
 'Account Participant File',
 ARRAY['AP_Participant_ID'],
 NULL),

('R009', 'C003',
 'An account must not appear simultaneously in both the Account File and the Pending File for the same CS_Unique_ID and DP_Acct_Identifier combination. Duplicate presence across both files must be blocked.',
 'Account File, Pending File',
 ARRAY['DP_Acct_Identifier', 'CS_Unique_ID'],
 NULL)

ON CONFLICT (rule_id) DO NOTHING;
