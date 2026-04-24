-- ============================================================
--  mock_data.sql
--  Creates a self-contained test schema in ANY PostgreSQL DB
--  (can be the same backend DB or a separate one).
--
--  psql -h HOST -U USER -d YOUR_TARGET_DB -f mock_data.sql
--
--  This schema is used as the "customer database" when testing
--  the Datasets → Rules → Execute pipeline in Kratos.
-- ============================================================

CREATE SCHEMA IF NOT EXISTS mock_data;

-- ── Customer File ─────────────────────────────────────────────
CREATE TABLE Customer (
    CS_Unique_ID VARCHAR(255),
    CS_Govt_ID VARCHAR(255),
    CS_Govt_ID_Type CHAR(3),
    CS_Type CHAR(3),
    CS_First_Name VARCHAR(255),
    CS_Middle_Name VARCHAR(255),
    CS_Last_Name VARCHAR(255),
    CS_Name_Suffix VARCHAR(50),
    CS_Entity_Name VARCHAR(255),
    CS_Street_Add_Ln1 VARCHAR(255),
    CS_Street_Add_Ln2 VARCHAR(255),
    CS_Street_Add_Ln3 VARCHAR(255),
    CS_City VARCHAR(255),
    CS_State VARCHAR(50),
    CS_ZIP VARCHAR(50),
    CS_Country VARCHAR(100),
    CS_Telephone VARCHAR(50),
    CS_Email VARCHAR(255),
    CS_Outstanding_Debt_Flag CHAR(1),
    CS_Security_Pledge_Flag CHAR(1)
);


-- ── Account File ──────────────────────────────────────────────
CREATE TABLE Account (
    CS_Unique_ID VARCHAR(255),
    DP_Acct_Identifier VARCHAR(255),
    DP_Right_Capacity CHAR(4),
    DP_Prod_Cat CHAR(3),
    DP_Allocated_Amt NUMERIC(14,2),
    DP_Acc_Int NUMERIC(14,2),
    DP_Total_Pl NUMERIC(14,2),
    DP_Hold_Amount NUMERIC(14,2),
    DP_Insured_Amount NUMERIC(14,2),
    DP_Uninsured_Amount NUMERIC(14,2),
    DP_Prepaid_Account_Flag CHAR(1),
    DP_PT_Account_Flag CHAR(1),
    DP_PT_Trans_Flag CHAR(1)
);

-- ── Account Participant File ──────────────────────────────────
CREATE TABLE Account_Participant (
    CS_Unique_ID VARCHAR(255),
    DP_Acct_Identifier VARCHAR(255),
    DP_Right_Capacity CHAR(4),
    DP_Prod_Category CHAR(3),
    AP_Allocated_Amount NUMERIC(14,2),
    AP_Participant_ID VARCHAR(255),
    AP_Govt_ID VARCHAR(255),
    AP_Entity_Name VARCHAR(255),
    AP_Govt_ID_Type CHAR(3),
    AP_First_Name VARCHAR(255),
    AP_Middle_Name VARCHAR(255),
    AP_Last_Name VARCHAR(255),
    AP_Participant_Type CHAR(3)
);

-- ── Pending File ──────────────────────────────────────────────
CREATE TABLE Pending (
    CS_Unique_ID VARCHAR(255),
    Pending_Reason CHAR(5),
    DP_Acct_Identifier VARCHAR(255),
    DP_Right_Capacity CHAR(4),
    DP_Prod_Category CHAR(3),
    DP_Cur_Bal NUMERIC(14,2),
    DP_Acc_Int NUMERIC(14,2),
    DP_Total_Pl NUMERIC(14,2),
    DP_Hold_Amount NUMERIC(14,2),
    DP_Prepaid_Account_Flag CHAR(1),
    CS_Govt_ID VARCHAR(255),
    CS_Govt_ID_Type CHAR(3),
    CS_First_Name VARCHAR(255),
    CS_Middle_Name VARCHAR(255),
    CS_Last_Name VARCHAR(255),
    CS_Name_Suffix VARCHAR(50),
    CS_Entity_Name VARCHAR(255),
    CS_Street_Add_Ln1 VARCHAR(255),
    CS_Street_Add_Ln2 VARCHAR(255),
    CS_Street_Add_Ln3 VARCHAR(255),
    CS_City VARCHAR(255),
    CS_State VARCHAR(50),
    CS_ZIP VARCHAR(50),
    CS_Country VARCHAR(100),
    CS_Telephone VARCHAR(50),
    CS_Email VARCHAR(255),
    CS_Outstanding_Debt_Flag CHAR(1),
    CS_Security_Pledge_Flag CHAR(1),
    DP_PT_Account_Flag CHAR(1),
    PT_Parent_Customer_ID VARCHAR(255),
    DP_PT_Trans_Flag CHAR(1)
);
