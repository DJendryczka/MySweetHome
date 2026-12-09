# MySweetHome

Edytor domu i działki w przeglądarce. Rysujesz w 2D, a obok od razu widzisz model 3D.

## Co potrafi

- **Ściany**: rysowanie klikaniem, dokładna długość z klawiatury (wpisz liczbę + Enter), przyciąganie do siatki i narożników. Ściany można przesuwać, wydłużać i obracać, a połączone ściany przesuwają się razem.
- **Okna, drzwi, drzwi tarasowe**: wstawianie kliknięciem na ścianę, przesuwanie wzdłuż ściany, zmiana szerokości i wysokości, kierunek otwierania drzwi.
- **Meble i wyposażenie**: kuchnia, salon, sypialnia, łazienka, schody. Każdy obiekt można przesuwać, obracać, zmieniać mu wymiary, kolor i wysokość montażu.
- **Ogród i podwórko**: granica działki, trawnik, kostka, żwir, taras, basen (4 kształty, głębokość, obrzeże), ogrodzenie, żywopłot, drzewa, krzewy, samochód, garaż (dach płaski / dwuspadowy / jednospadowy, brama), domek narzędziowy, szklarnia.
- **Widok 3D**: obracanie, widok z góry, niskie ściany (podgląd wnętrza), spacer w pierwszej osobie (WASD), zdjęcie PNG.
- **Zapis**: projekt zapisuje się automatycznie w przeglądarce, a do pliku `.json` przyciskiem Zapisz. Otwórz wczytuje taki plik.
- Cofnij i ponów (Ctrl+Z / Ctrl+Y).

## Skróty klawiszowe

| Klawisz | Działanie |
|---|---|
| V / W / D / O / F | zaznacz / ściana / drzwi / okno / ogrodzenie |
| liczba + Enter | długość rysowanej ściany w metrach |
| Shift | rysowanie pod dowolnym kątem |
| R (Shift+R) | obrót zaznaczonego obiektu o 90° |
| strzałki (Shift) | przesunięcie o 5 cm (50 cm) |
| Ctrl+D | duplikuj |
| Delete | usuń |
| Spacja + mysz | przesuwanie widoku |
| Esc | zakończ rysowanie / odznacz |

## Uruchomienie lokalnie

```bash
npm install
npm run dev
```

Build produkcyjny: `npm run build` (wynik w `dist/`). Push na `main` publikuje aplikację na GitHub Pages przez GitHub Actions.

## Struktura

- `src/model.js`: dane projektu, geometria, cofnij/ponów, projekt startowy (dom 12 × 10 m)
- `src/editor2d.js`: edytor planu 2D (canvas)
- `src/view3d.js`: widok 3D (Three.js)
- `src/catalog.js`: biblioteka mebli, obiektów ogrodowych i rodzajów stref
- `src/ui.js`: panel narzędzi i panel właściwości
- `src/main.js`: start aplikacji, przyciski, skróty klawiszowe

Jednostki: metry. Na planie oś X biegnie w prawo, a Y w dół.
