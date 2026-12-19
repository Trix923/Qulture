"""Livres : les 1 000 livres les plus notés sur Goodreads (jeu de données goodbooks-10k).

Source : dépôt GitHub zygmuntz/goodbooks-10k (CC BY-SA 4.0) : titres, auteurs, année de première parution,
nombre de notes et adresse de la couverture (sur Goodreads ; le site la relaie). Les livres sans couverture
sont écartés. Titres en anglais, sauf les plus connus, traduits à la main (TITRES_FR) ; le titre anglais
reste toujours accepté.

Popularité : le nombre de notes sur Goodreads.

    pip install requests
    python preparer_livres.py          -> livres.csv.gz (quelques secondes)
"""

import csv
import gzip
import io
import os
import re

import requests

ICI = os.path.dirname(os.path.abspath(__file__))
FICHIER = os.path.join(ICI, "livres.csv.gz")
SOURCE = "https://raw.githubusercontent.com/zygmuntz/goodbooks-10k/master/books.csv"
NOMBRE = 1000

# Titre français des livres les plus connus (clé : titre anglais, sans le nom de la série)
TITRES_FR = {
    "The Hunger Games": "Hunger Games", "Harry Potter and the Sorcerer's Stone": "Harry Potter à l'école des sorciers",
    "Twilight": "Fascination", "To Kill a Mockingbird": "Ne tirez pas sur l'oiseau moqueur",
    "The Great Gatsby": "Gatsby le Magnifique", "The Fault in Our Stars": "Nos étoiles contraires",
    "The Hobbit": "Le Hobbit", "The Catcher in the Rye": "L'Attrape-cœurs", "Pride and Prejudice": "Orgueil et Préjugés",
    "Angels & Demons": "Anges et Démons", "The Diary of a Young Girl": "Le Journal d'Anne Frank", "Divergent": "Divergente",
    "Animal Farm": "La Ferme des animaux", "Harry Potter and the Prisoner of Azkaban": "Harry Potter et le Prisonnier d'Azkaban",
    "Catching Fire": "L'Embrasement", "The Kite Runner": "Les Cerfs-volants de Kaboul",
    "The Girl with the Dragon Tattoo": "Les hommes qui n'aimaient pas les femmes",
    "Harry Potter and the Chamber of Secrets": "Harry Potter et la Chambre des secrets",
    "The Fellowship of the Ring": "La Communauté de l'anneau", "Harry Potter and the Goblet of Fire": "Harry Potter et la Coupe de feu",
    "Harry Potter and the Deathly Hallows": "Harry Potter et les Reliques de la Mort",
    "Harry Potter and the Order of the Phoenix": "Harry Potter et l'Ordre du phénix", "Mockingjay": "La Révolte",
    "Harry Potter and the Half-Blood Prince": "Harry Potter et le Prince de sang-mêlé", "Romeo and Juliet": "Roméo et Juliette",
    "Lord of the Flies": "Sa Majesté des mouches",
    "The Lion, the Witch, and the Wardrobe": "Le Lion, la Sorcière blanche et l'Armoire magique",
    "The Help": "La Couleur des sentiments", "Of Mice and Men": "Des souris et des hommes", "The Da Vinci Code": "Da Vinci Code",
    "The Lightning Thief": "Percy Jackson : Le Voleur de foudre", "Fifty Shades of Grey": "Cinquante nuances de Grey",
    "A Game of Thrones": "Le Trône de fer", "Memoirs of a Geisha": "Geisha", "The Alchemist": "L'Alchimiste",
    "The Giver": "Le Passeur", "Little Women": "Les Quatre Filles du docteur March", "Eat, Pray, Love": "Mange, prie, aime",
    "The Book Thief": "La Voleuse de livres", "City of Bones": "La Cité des ténèbres", "New Moon": "Tentation",
    "Eclipse": "Hésitation", "Breaking Dawn": "Révélation", "Water for Elephants": "De l'eau pour les éléphants",
    "Charlotte's Web": "Le Petit Monde de Charlotte", "The Notebook": "N'oublie jamais", "Brave New World": "Le Meilleur des mondes",
    "The Girl on the Train": "La Fille du train", "Life of Pi": "L'Histoire de Pi", "The Golden Compass": "Les Royaumes du Nord",
    "The Adventures of Huckleberry Finn": "Les Aventures de Huckleberry Finn",
    "The Hitchhiker's Guide to the Galaxy": "Le Guide du voyageur galactique", "Wuthering Heights": "Les Hauts de Hurlevent",
    "The Perks of Being a Wallflower": "Le Monde de Charlie", "Gone with the Wind": "Autant en emporte le vent",
    "The Curious Incident of the Dog in the Night-Time": "Le Bizarre Incident du chien pendant la nuit",
    "My Sister's Keeper": "Ma vie pour la tienne", "Slaughterhouse-Five": "Abattoir 5",
    "A Thousand Splendid Suns": "Mille soleils splendides", "Ender's Game": "La Stratégie Ender", "The Shining": "Shining",
    "Looking for Alaska": "Qui es-tu Alaska ?", "The Host": "Les Âmes vagabondes", "The Time Traveler's Wife": "Le Temps n'est rien",
    "Sense and Sensibility": "Raison et Sentiments", "The Little Prince": "Le Petit Prince",
    "Bridget Jones's Diary": "Le Journal de Bridget Jones", "The Maze Runner": "L'Épreuve", "Night": "La Nuit",
    "The Odyssey": "L'Odyssée", "The Devil Wears Prada": "Le diable s'habille en Prada", "The Secret Garden": "Le Jardin secret",
    "A Tale of Two Cities": "Le Conte de deux cités", "Where the Wild Things Are": "Max et les Maximonstres",
    "Miss Peregrine’s Home for Peculiar Children": "Miss Peregrine et les enfants particuliers",
    "The Handmaid's Tale": "La Servante écarlate", "The Picture of Dorian Gray": "Le Portrait de Dorian Gray",
    "Me Before You": "Avant toi", "The Girl Who Played with Fire": "La fille qui rêvait d'un bidon d'essence et d'une allumette",
    "The Count of Monte Cristo": "Le Comte de Monte-Cristo", "The Adventures of Tom Sawyer": "Les Aventures de Tom Sawyer",
    "Fifty Shades Darker": "Cinquante nuances plus sombres", "The Old Man and the Sea": "Le Vieil Homme et la Mer",
    "A Clash of Kings": "La Bataille des rois", "Outlander": "Le Chardon et le Tartan", "Gone Girl": "Les Apparences",
    "The Two Towers": "Les Deux Tours", "The Return of the King": "Le Retour du roi", "The Lord of the Rings": "Le Seigneur des anneaux",
    "Crime and Punishment": "Crime et Châtiment", "Anna Karenina": "Anna Karénine", "War and Peace": "Guerre et Paix",
    "The Stranger": "L'Étranger", "Madame Bovary": "Madame Bovary", "Don Quixote": "Don Quichotte",
    "One Hundred Years of Solitude": "Cent ans de solitude", "The Metamorphosis": "La Métamorphose",
    "The Little Mermaid": "La Petite Sirène", "Alice's Adventures in Wonderland": "Alice au pays des merveilles",
    "The Wonderful Wizard of Oz": "Le Magicien d'Oz", "Twenty Thousand Leagues Under the Sea": "Vingt mille lieues sous les mers",
    "Around the World in Eighty Days": "Le Tour du monde en quatre-vingts jours", "The Three Musketeers": "Les Trois Mousquetaires",
    "The Hunchback of Notre-Dame": "Notre-Dame de Paris", "The Name of the Rose": "Le Nom de la rose",
    "The Silence of the Lambs": "Le Silence des agneaux", "It": "Ça", "Misery": "Misery", "The Stand": "Le Fléau",
    "Carrie": "Carrie", "Pet Sematary": "Simetierre", "The Green Mile": "La Ligne verte",
    "The Chronicles of Narnia": "Le Monde de Narnia", "Jurassic Park": "Jurassic Park", "The Godfather": "Le Parrain",
    "The Road": "La Route", "Lolita": "Lolita", "The Grapes of Wrath": "Les Raisins de la colère", "Dune": "Dune",
    "The Martian": "Seul sur Mars", "Ready Player One": "Player One", "Sapiens": "Sapiens",
    "The Art of War": "L'Art de la guerre", "The Prince": "Le Prince", "The Iliad": "L'Iliade",
    "Matilda": "Matilda", "Charlie and the Chocolate Factory": "Charlie et la Chocolaterie", "The BFG": "Le Bon Gros Géant",
    "Peter Pan": "Peter Pan", "The Jungle Book": "Le Livre de la jungle", "Treasure Island": "L'Île au trésor",
    "The Lovely Bones": "Lovely Bones", "The Secret Life of Bees": "Le Secret de Lily Owens", "Holes": "Le Passage",
    "The Glass Castle": "Le Château de verre", "A Wrinkle in Time": "Un raccourci dans le temps", "City of Glass": "La Cité de verre",
    "A Walk to Remember": "Le Temps d'un automne", "Tuesdays with Morrie": "La Dernière Leçon",
    "Insurgent": "L'Insurgée", "Allegiant": "Au-delà du mur", "Paper Towns": "La Face cachée de Margo", "Wonder": "Wonder",
}


def nettoyer(titre):
    """'The Hunger Games (The Hunger Games, #1)' -> 'The Hunger Games'."""
    return re.sub(r"\s*\([^()]*#[\d.]+\)\s*$", "", titre).strip()


def main():
    livres = list(csv.DictReader(io.StringIO(requests.get(SOURCE, timeout=120).content.decode("utf-8"))))
    livres = [l for l in livres if "nophoto" not in l["image_url"]]
    livres.sort(key=lambda l: -int(l["ratings_count"]))
    lignes, vus = [], set()
    for l in livres:
        anglais = nettoyer(l["title"])
        if anglais.lower() in vus:   # deux éditions du même livre : la plus notée seulement
            continue
        vus.add(anglais.lower())
        francais = TITRES_FR.get(anglais)
        autres = [anglais] if francais else []
        original = l["original_title"].strip()
        if original and original.lower() not in (anglais.lower(), (francais or "").lower()) and len(original) < 80:
            autres.append(original)
        annee = l["original_publication_year"].split(".")[0]
        auteurs = [a.strip() for a in l["authors"].split(",")][:2]
        lignes.append({
            "source": "goodreads", "source_id": l["goodreads_book_id"], "categorie": "livre",
            "titre": francais or anglais, "titre_alt": "|".join(autres),
            "annee": annee if annee.lstrip("-").isdigit() and int(annee) > 0 else "",
            "resume": "", "createurs": ", ".join(auteurs),
            # Couverture en grand format ("l") plutôt que la moyenne ("m") donnée par le jeu de données
            "image": re.sub(r"(/books/\d+)m/", r"\1l/", l["image_url"]),
            "popularite": int(l["ratings_count"]), "note": "", "genres": "", "resume_en": "",
            "page": f"https://www.goodreads.com/book/show/{l['goodreads_book_id']}",
        })
        if len(lignes) == NOMBRE:
            break
    with gzip.open(FICHIER, "wt", encoding="utf-8", newline="") as f:
        ecrivain = csv.DictWriter(f, fieldnames=list(lignes[0].keys()))
        ecrivain.writeheader()
        ecrivain.writerows(lignes)
    print(f"{len(lignes)} livres -> {FICHIER} ({sum(1 for l in lignes[:100] if l['titre'] in TITRES_FR.values())} titres français dans les 100 premiers)")


if __name__ == "__main__":
    main()
