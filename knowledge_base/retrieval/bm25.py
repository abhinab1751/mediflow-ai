"""Word-based ranking (BM25) with stemming. Small, explainable, no AI service needed."""

import re
from collections import Counter
from math import log

import snowballstemmer

_stem = snowballstemmer.stemmer("english").stemWord
STOPWORDS = set("""a about after again all also am an and any are as at be because been before being
between both but by can could did do does doing down during each few for from further had has have
having he her here hers him his how i if in into is it its just me more most my no nor not now of off
on once only or other our out over own same she should so some such than that the their them then
there these they this those through to too under until up very was we were what when where which
while who whom why will with would you your""".split())


def tokenize(text: str) -> list[str]:
    words = re.findall(r"[^\W_]+", text.lower())
    return [_stem(word) for word in words if word not in STOPWORDS]


class BM25Index:
    def __init__(self, docs: list[tuple[str, str]], k1: float = 1.5, b: float = 0.75):
        self.k1, self.b = k1, b
        self.keys = [key for key, _ in docs]
        self.counts = [Counter(tokenize(text)) for _, text in docs]
        self.lengths = [sum(count.values()) for count in self.counts]
        self.average = sum(self.lengths) / len(docs) if docs else 0
        frequency = Counter(term for count in self.counts for term in count)
        total = len(docs)
        self.idf = {t: log(1 + (total - n + 0.5) / (n + 0.5)) for t, n in frequency.items()}

    def search(self, query: str, limit: int = 5, min_coverage: float = 0.5):
        """Returns (key, score, coverage). Coverage is the share of query words found.

        A chunk that matches too few of the query's words is not evidence, however it scores.
        """
        terms = list(dict.fromkeys(tokenize(query)))
        if not terms or not self.keys:
            return []
        found = []
        for i, count in enumerate(self.counts):
            matched = [t for t in terms if t in count]
            coverage = len(matched) / len(terms)
            if not matched or coverage < min_coverage:
                continue
            norm = 1 - self.b + self.b * self.lengths[i] / self.average
            score = sum(self.idf[t] * count[t] * (self.k1 + 1) / (count[t] + self.k1 * norm)
                        for t in matched)
            found.append((self.keys[i], score, coverage))
        return sorted(found, key=lambda item: -item[1])[:limit]
