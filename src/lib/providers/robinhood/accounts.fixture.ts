export const registration = "sample-registration-id";
export const individual = "101002345";
export const individualCrypto = "901000000123";
export const mcp = "202006789";
export const mcpCrypto = "902000000456";

export const sampleAccounts = {
  accounts: [
    { account_number: individual, rhs_account_number: individual, rhc_account_number: individualCrypto, type: "margin", brokerage_account_type: "individual", agentic_allowed: false },
    { account_number: mcp, rhs_account_number: mcp, rhc_account_number: mcpCrypto, type: "limited_margin", brokerage_account_type: "individual", agentic_allowed: true },
  ],
};
