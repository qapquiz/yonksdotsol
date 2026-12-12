import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// ─── tokens/index.ts: fetchTokenFromRpc ─────────────────────────────────────

describe('fetchTokenFromRpc', () => {
  const mockRpcResponse = {
    result: {
      id: 'So11111111111111111111111111111111111111112',
      token_info: {
        supply: 1_000_000_000,
        decimals: 9,
        price_info: {
          price_per_token: 150.5,
          currency: 'USD',
        },
      },
      content: {
        links: {
          image: 'https://example.com/sol.png',
        },
        metadata: { symbol: 'SOL' },
      },
    },
  }

  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(mockRpcResponse),
      }),
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('fetches and parses token data from RPC', async () => {
    const { fetchTokenFromRpc } = await import('../../tokens')

    const result = await fetchTokenFromRpc('So11111111111111111111111111111111111111112')

    expect(result).toEqual({
      mint: 'So11111111111111111111111111111111111111112',
      symbol: 'SOL',
      supply: 1_000_000_000,
      decimals: 9,
      cdn_url: 'https://example.com/sol.png',
      price_info: {
        price_per_token: 150.5,
        currency: 'USD',
      },
    })
  })

  it('sends POST request to RPC with correct params', async () => {
    const { fetchTokenFromRpc } = await import('../../tokens')

    await fetchTokenFromRpc('test-mint')

    const call = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(call[0]).toBeTypeOf('string')
    expect(call[1].method).toBe('POST')
    expect(call[1].headers).toEqual({ 'Content-Type': 'application/json' })
    expect(call[1].body).toBeTypeOf('string')

    const body = JSON.parse(call[1].body)
    expect(body.method).toBe('getAsset')
    expect(body.params.id).toBe('test-mint')
  })

  it('throws on HTTP error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
      }),
    )

    const { fetchTokenFromRpc } = await import('../../tokens')

    await expect(fetchTokenFromRpc('test-mint')).rejects.toThrow('HTTP error: 429')
  })

  it('throws on RPC error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            error: { message: 'Asset not found' },
          }),
      }),
    )

    const { fetchTokenFromRpc } = await import('../../tokens')

    await expect(fetchTokenFromRpc('bad-mint')).rejects.toThrow('Asset not found')
  })

  it.each<[string, Record<string, unknown>, Record<string, string> | undefined]>([
    ['no price_info', { supply: 1_000_000_000, decimals: 9 }, { symbol: 'SOL' }],
    [
      'no symbol',
      { supply: 1_000_000_000, decimals: 9, price_info: { price_per_token: 150.5, currency: 'USD' } },
      undefined,
    ],
  ])('rejects a getAsset body without a usable price or symbol (%s)', async (_name, tokenInfo, metadata) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            result: {
              id: 'So11111111111111111111111111111111111111112',
              token_info: tokenInfo,
              content: { links: { image: 'https://example.com/sol.png' }, metadata },
            },
          }),
      }),
    )

    const { fetchTokenFromRpc } = await import('../../tokens')

    await expect(fetchTokenFromRpc('So11111111111111111111111111111111111111112')).rejects.toThrow()
  })

  const WSOL_GETASSET = {
    jsonrpc: '2.0',
    id: 1,
    result: {
      interface: 'FungibleToken',
      id: 'So11111111111111111111111111111111111111112',
      content: {
        $schema: 'https://schema.metaplex.com/nft1.0.json',
        json_uri:
          'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/So11111111111111111111111111111111111111112/logo.png',
        files: [
          {
            uri: 'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/So11111111111111111111111111111111111111112/logo.png',
            mime: 'image/png',
          },
        ],
        metadata: { name: 'Wrapped SOL', symbol: 'SOL' },
        links: {
          image:
            'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/So11111111111111111111111111111111111111112/logo.png',
        },
        category: 'image',
      },
      authorities: [{ address: 'AqH29mZfQFgRpfwaPoTMWSKJ5kqauoc1FwVBRksZyQrt', scopes: ['full'] }],
      compression: {
        eligible: false,
        compressed: false,
        data_hash: '',
        creator_hash: '',
        asset_hash: '',
        tree: '',
        seq: 0,
        leaf_id: 0,
      },
      grouping: [],
      royalty: {
        royalty_model: 'creators',
        target: null,
        percent: 0.0,
        basis_points: 0,
        primary_sale_happened: false,
        locked: false,
      },
      creators: [],
      ownership: {
        frozen: false,
        delegated: false,
        delegate: null,
        ownership_model: 'token',
        owner: '71HuFmuYAFEFUna2x2R4HJjrFNQHGuagW3gUMFToL9tk',
      },
      mutable: true,
      burnt: false,
      token_info: { supply: 0, decimals: 9, token_program: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' },
    },
  }

  it('parses the live WSOL getAsset body once token_info carries a price_info', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            ...WSOL_GETASSET,
            result: {
              ...WSOL_GETASSET.result,
              token_info: {
                ...WSOL_GETASSET.result.token_info,
                price_info: { price_per_token: 213.37, currency: 'USD' },
              },
            },
          }),
      }),
    )

    const { fetchTokenFromRpc } = await import('../../tokens')

    expect(await fetchTokenFromRpc('So11111111111111111111111111111111111111112')).toEqual({
      mint: 'So11111111111111111111111111111111111111112',
      symbol: 'SOL',
      supply: 0,
      decimals: 9,
      cdn_url:
        'https://raw.githubusercontent.com/solana-labs/token-list/main/assets/mainnet/So11111111111111111111111111111111111111112/logo.png',
      price_info: { price_per_token: 213.37, currency: 'USD' },
    })
  })

  it('rejects the live WSOL getAsset body with the price message, not the symbol message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(WSOL_GETASSET),
      }),
    )

    const { fetchTokenFromRpc } = await import('../../tokens')

    const error: unknown = await fetchTokenFromRpc('So11111111111111111111111111111111111111112').catch((e) => e)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toContain('has no usable price')
    expect((error as Error).message).not.toContain('has no symbol')
  })
})

describe('fetchTokensFromRpc (batch)', () => {
  function batchAsset(id: string, symbol: string) {
    return {
      id,
      token_info: {
        supply: 1_000_000,
        decimals: 9,
        price_info: { price_per_token: 1, currency: 'USD' },
      },
      content: { links: { image: `https://example.com/${symbol}.png` }, metadata: { symbol } },
    }
  }

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends one getAssetBatch POST with all mints and parses aligned results', async () => {
    const { fetchTokensFromRpc } = await import('../../tokens')
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ result: [batchAsset('MINT_A', 'AAA'), batchAsset('MINT_B', 'BBB')] }),
      }),
    )

    const result = await fetchTokensFromRpc(['MINT_A', 'MINT_B'])

    expect(fetch).toHaveBeenCalledTimes(1)
    const call = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]
    const body = JSON.parse(call[1].body)
    expect(body.method).toBe('getAssetBatch')
    expect(body.params.ids).toEqual(['MINT_A', 'MINT_B'])
    expect(result.get('MINT_A')?.symbol).toBe('AAA')
    expect(result.get('MINT_B')?.symbol).toBe('BBB')
  })

  it('omits mints whose batch entry came back null', async () => {
    const { fetchTokensFromRpc } = await import('../../tokens')
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ result: [batchAsset('MINT_A', 'AAA'), null] }),
      }),
    )

    const result = await fetchTokensFromRpc(['MINT_A', 'MINT_B'])

    expect(result.has('MINT_A')).toBe(true)
    expect(result.has('MINT_B')).toBe(false)
  })

  it('omits mints whose entry has no price or symbol', async () => {
    const { fetchTokensFromRpc } = await import('../../tokens')
    const unpriced = {
      id: 'MINT_B',
      token_info: { supply: 1_000_000, decimals: 9 },
      content: { links: { image: 'https://example.com/BBB.png' } },
    }
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ result: [batchAsset('MINT_A', 'AAA'), unpriced] }),
      }),
    )

    const result = await fetchTokensFromRpc(['MINT_A', 'MINT_B'])

    expect(result.has('MINT_A')).toBe(true)
    expect(result.has('MINT_B')).toBe(false)
  })
})
