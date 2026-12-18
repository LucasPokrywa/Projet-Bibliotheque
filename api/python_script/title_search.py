import json
import re
import sys
import unicodedata

import requests
from isbn_scrap import GoogleBooksSource


def normalize(value):
    plain = unicodedata.normalize("NFD", value.casefold())
    return " ".join(re.findall(r"[^\W_]+", "".join(c for c in plain if not unicodedata.combining(c))))


def distance(a, b):
    # Levenshtein, en ne conservant que la ligne précédente.
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        previous, row = row, [i]
        for j, y in enumerate(b, 1):
            row.append(min(previous[j] + 1, row[-1] + 1, previous[j-1] + (x != y)))
    return row[-1]


def score(query, value):
    value = normalize(value)[:255]
    if query == value:
        return 0
    if query in value:
        return 1
    return 2 + min(distance(query, part) for part in [value, *value.split()])


def edition(item):
    info = item.get("volumeInfo") if isinstance(item, dict) else None
    if not isinstance(info, dict):
        return None

    def values(field):
        value = info.get(field)
        return value if isinstance(value, list) else []

    def string(field):
        value = info.get(field)
        return value.strip() if isinstance(value, str) else ""

    book = {key: string(key) for key in ("title", "subtitle", "publisher", "publishedDate", "language")}
    book["authors"] = [a.strip() for a in values("authors") if isinstance(a, str) and a.strip()]
    for code in values("industryIdentifiers"):
        if not isinstance(code, dict):
            continue
        if code.get("type") in ("ISBN_10", "ISBN_13") and isinstance(code.get("identifier"), str):
            book[code["type"].lower().replace("_", "")] = code["identifier"]
    links = info.get("imageLinks")
    url = links.get("thumbnail") if isinstance(links, dict) else None
    if isinstance(url, str) and re.match(r"^https?://books\.google(?:usercontent)?\.com/", url):
        book["thumbnail"] = url.replace("http:", "https:")
    return book


def search(title, author, offset, alternative=False):
    source = GoogleBooksSource()
    title, author = normalize(title), normalize(author)

    def fetch(query):
        if author:
            query += f" inauthor:{author}"
        response = source.volumes(query, timeout=5, maxResults=40, startIndex=offset)
        response.raise_for_status()
        data = response.json()
        items = data.get("items") or []
        books = [edition(item) for item in items]
        books = [b for b in books if b and b["title"]]
        for book in books:
            book["rank"] = score(title, book["title"])
            if author:
                book["rank"] += score(author, " ".join(book["authors"]))
        books.sort(key=lambda book: book["rank"])
        return {"items": books, "more": len(items) == 40 and data.get("totalItems", 0) > offset + 40}

    result = fetch(title if alternative else "intitle:" + title)
    if not result["items"] and not offset and not alternative:
        # Recherche libre pour bénéficier des corrections de Google.
        result = fetch(title)
        alternative = True
    if alternative:
        result["alternative"] = True
    return result


if __name__ == "__main__":
    try:
        print(json.dumps(search(*json.loads(sys.argv[1]))))
    except requests.HTTPError as error:
        print(json.dumps({"error": error.response.status_code}))
