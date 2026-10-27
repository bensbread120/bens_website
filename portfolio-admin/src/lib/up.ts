// Up Bank API (read-only). Uses a personal access token from api.up.com.au.
// Reads account balances, categories and transactions; it can't move money.

const UP_BASE = "https://api.up.com.au/api/v1"

export type UpAccountResource = {
  id: string
  attributes: {
    displayName: string
    accountType: "SAVER" | "TRANSACTIONAL" | "HOME_LOAN"
    // JOINT = a 2Up account
    ownershipType: "INDIVIDUAL" | "JOINT"
    balance: { currencyCode: string; value: string; valueInBaseUnits: number }
  }
}

// Only the transaction fields the spending reports use
export type UpTransactionResource = {
  id: string
  attributes: {
    status: "HELD" | "SETTLED"
    description: string
    amount: { valueInBaseUnits: number }
    isCategorizable: boolean
    createdAt: string
  }
  relationships: {
    account: { data: { id: string } }
    // Set when the money moved between two of your own Up accounts
    transferAccount: { data: { id: string } | null }
    category: { data: { id: string } | null }
    parentCategory: { data: { id: string } | null }
  }
}

export type UpCategoryResource = {
  id: string
  attributes: { name: string }
  relationships: { parent: { data: { id: string } | null } }
}

type Page<T> = { data: T[]; links: { prev: string | null; next: string | null } }

export function upEnabled(): boolean {
  return Boolean(process.env.UP_API_TOKEN)
}

async function upGet<T>(url: string): Promise<T> {
  const token = process.env.UP_API_TOKEN
  if (!token) throw new Error("Up isn't connected. Set UP_API_TOKEN.")

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  })

  if (!res.ok) {
    // Don't log the body: error responses can echo request details
    console.error("Up error:", res.status, new URL(url).pathname)
    throw new Error(
      res.status === 401
        ? "Up rejected the token. Generate a new one and update UP_API_TOKEN."
        : res.status === 429
          ? "Up rate limit reached, try again shortly"
          : `Up request failed (${res.status})`
    )
  }

  return res.json()
}

// Every account, following Up's pagination links
export async function getUpAccounts(): Promise<UpAccountResource[]> {
  const accounts: UpAccountResource[] = []
  let url: string | null = `${UP_BASE}/accounts?page[size]=100`
  for (let page = 0; url && page < 10; page++) {
    const result: Page<UpAccountResource> = await upGet(url)
    accounts.push(...result.data)
    url = result.links.next
  }
  return accounts
}

export async function getUpCategories(): Promise<UpCategoryResource[]> {
  const result: Page<UpCategoryResource> = await upGet(`${UP_BASE}/categories`)
  return result.data
}

// Every transaction created at or after `since`, across all accounts, newest first
export async function getUpTransactions(since: Date): Promise<UpTransactionResource[]> {
  const transactions: UpTransactionResource[] = []
  const params = new URLSearchParams({ "page[size]": "100", "filter[since]": since.toISOString() })
  let url: string | null = `${UP_BASE}/transactions?${params}`
  // 100 pages = 10,000 transactions, far more than a couple of years
  for (let page = 0; url && page < 100; page++) {
    const result: Page<UpTransactionResource> = await upGet(url)
    transactions.push(...result.data)
    url = result.links.next
  }
  return transactions
}
