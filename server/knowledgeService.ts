import type { KnowledgeDocPayload } from './types.ts';

export interface KnowledgeChunk {
  id: string;
  docId: string;
  docTitle: string;
  sourceType: string;
  chunkIndex: number;
  text: string;
}

export interface RetrievedChunk extends KnowledgeChunk {
  score: number;
}

const STOP_WORDS = new Set([
  'the', 'is', 'at', 'which', 'on', 'a', 'an', 'and', 'or', 'for', 'to', 'of',
  'in', 'with', 'can', 'you', 'me', 'tell', 'what', 'how', 'much', 'does', 'it',
  'this', 'that', 'are', 'be', 'do', 'we', 'have', 'please', 'about', 'kya', 'hai',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
}

export function chunkDocument(
  doc: KnowledgeDocPayload,
  maxChars = 480,
  overlapChars = 80
): KnowledgeChunk[] {
  const clean = (doc.content || '').trim();
  if (!clean) return [];

  const paragraphs = clean
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: KnowledgeChunk[] = [];
  let buffer = '';

  const flush = () => {
    if (!buffer.trim()) return;
    chunks.push({
      id: `${doc.id}-chunk-${chunks.length}`,
      docId: doc.id,
      docTitle: doc.title,
      sourceType: doc.sourceType,
      chunkIndex: chunks.length,
      text: buffer.trim(),
    });
  };

  for (const para of paragraphs) {
    if ((buffer + '\n\n' + para).length <= maxChars) {
      buffer = buffer ? `${buffer}\n\n${para}` : para;
    } else if (para.length > maxChars) {
      if (buffer) {
        flush();
        buffer = '';
      }
      let offset = 0;
      while (offset < para.length) {
        const slice = para.slice(offset, offset + maxChars);
        chunks.push({
          id: `${doc.id}-chunk-${chunks.length}`,
          docId: doc.id,
          docTitle: doc.title,
          sourceType: doc.sourceType,
          chunkIndex: chunks.length,
          text: slice.trim(),
        });
        offset += Math.max(1, maxChars - overlapChars);
      }
    } else {
      flush();
      const tail = buffer.slice(Math.max(0, buffer.length - overlapChars));
      buffer = tail ? `${tail}\n${para}` : para;
    }
  }

  flush();
  return chunks;
}

/**
 * Grounded lexical + intent-synonym retrieval across agent knowledge documents.
 * Recognizes pricing/budget/availability paraphrases without external paid vector indexes.
 */
export function retrieveRelevantChunks(
  query: string,
  docs: KnowledgeDocPayload[],
  topK = 4
): RetrievedChunk[] {
  if (!query.trim() || docs.length === 0) return [];

  const expandedQuery = expandDomainSynonyms(query);
  const queryTokens = new Set(tokenize(expandedQuery));
  if (queryTokens.size === 0) return [];

  const allChunks = docs.flatMap((doc) => chunkDocument(doc));
  const scored: RetrievedChunk[] = [];

  for (const chunk of allChunks) {
    const chunkTokens = tokenize(`${chunk.docTitle} ${chunk.text}`);
    if (chunkTokens.length === 0) continue;

    let matches = 0;
    const matchedUnique = new Set<string>();
    for (const token of chunkTokens) {
      if (queryTokens.has(token)) {
        matches += 1;
        matchedUnique.add(token);
      }
    }

    if (matchedUnique.size === 0) continue;

    const coverage = matchedUnique.size / queryTokens.size;
    const density = matches / Math.sqrt(chunkTokens.length);
    const titleBoost = tokenize(chunk.docTitle).some((t) => queryTokens.has(t)) ? 0.35 : 0;
    const score = Number((coverage * 0.65 + density * 0.35 + titleBoost).toFixed(4));

    scored.push({ ...chunk, score });
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, topK);
}

function expandDomainSynonyms(query: string): string {
  const lower = query.toLowerCase();
  const extra: string[] = [];

  if (/(price|cost|budget|lakh|crore|rate|kitna|daam|mrp|quote)/.test(lower)) {
    extra.push('price cost budget lakh crore rate mrp pricing amount');
  }
  if (/(bhk|flat|apartment|villa|property|plot|ready|possession|visit)/.test(lower)) {
    extra.push('bhk flat apartment property possession ready visit sqft location');
  }
  if (/(order|stock|inventory|available|quantity|dispatch|delivery|sku)/.test(lower)) {
    extra.push('order stock available quantity delivery dispatch catalog sku');
  }
  if (/(discount|offer|scheme|credit|payment|refund|warranty)/.test(lower)) {
    extra.push('discount offer credit payment terms policy approval');
  }

  return extra.length > 0 ? `${query} ${extra.join(' ')}` : query;
}
