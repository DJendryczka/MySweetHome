// Short user guide, shown from the "?" button and the account menu (current language).
import { getLang } from './i18n.js';

const HELP = {
  pl: `
<h3>1. Zacznij projekt</h3>
<ol>
  <li><b>Nowy</b> (górny pasek) → wybierz <b>Pusty projekt</b>, <b>Z rzutu</b> (wczytujesz zdjęcie, PDF albo DXF planu) lub <b>Przykład</b>.</li>
  <li>Masz rzut? <b>Wczytaj rzut…</b> po lewej, potem <b>Kalibruj skalę</b>: kliknij dwa punkty na rysunku i wpisz prawdziwą odległość między nimi.</li>
  <li>Nazwę projektu wpisujesz obok logo. Projekt <b>zapisuje się sam w chmurze</b> – status widzisz obok nazwy.</li>
</ol>
<h3>2. Ściany, okna, drzwi</h3>
<ul>
  <li><b>Ściana (W)</b>: klikaj kolejne narożniki, podwójne kliknięcie albo Esc kończy. W trakcie możesz wpisać długość z klawiatury i nacisnąć Enter.</li>
  <li><b>Drzwi (D)</b> i <b>Okno (O)</b>: kliknij na ścianę. Po zaznaczeniu widać wymiary do sąsiednich ścian, a w panelu po prawej ustawisz szerokość, wysokość, kolor ramy, podział, kształt góry.</li>
  <li><b>Wymiary domu</b> zmienisz w panelu <b>Projekt</b> (kliknij puste miejsce na planie).</li>
</ul>
<h3>3. Pokoje, ogród, meble</h3>
<ul>
  <li><b>Strefy i podłogi</b> (lewa strona): pokój, taras, trawnik, działka… Klikasz narożniki, zamykasz klikając pierwszy punkt.</li>
  <li><b>Meble i obiekty</b>: wybierz z biblioteki (jest wyszukiwarka) i kliknij na planie. Szafki i łóżka same stają tyłem do ściany i <b>doklejają się</b> do ścian i do siebie (Alt = bez doklejania).</li>
  <li><b>R</b> obraca o 90°, strzałki przesuwają o 5 cm, <b>Ctrl+D</b> duplikuje, <b>Delete</b> usuwa, <b>Ctrl+Z</b> cofa.</li>
</ul>
<h3>4. Piętro i dach</h3>
<ol>
  <li>Panel <b>Projekt</b> → <b>Piętro i dach</b> → zaznacz <b>Dach dwuspadowy</b> i wpisz kąt, ściankę kolankową, wysokości.</li>
  <li>Nad planem przełącz <b>Parter / Piętro</b>. Na piętrze parter widać na szaro, a ściany i meble same przycinają się do skosów.</li>
  <li>Schody: w panelu schodów ustawisz zakręt, barierkę, <b>wysokość do piętra</b>, wolną wysokość nad głową i jednym kliknięciem przejście przez ściankę kolankową.</li>
</ol>
<h3>5. Oglądanie</h3>
<ul>
  <li><b>2D / 2D+3D / 3D</b> w prawym górnym rogu. W 3D: przeciągaj = obrót, prawy przycisk = przesuwanie, kółko = zoom, <b>podwójne kliknięcie</b> = skup na obiekcie.</li>
  <li>Lista widoku: <b>cały dom z dachem / bez dachu / tylko parter</b>. <b>Spacer</b> = chodzenie po domu (WASD + mysz).</li>
  <li><b>Zdjęcie PNG</b> zapisuje obraz widoku 3D.</li>
</ul>
<h3>6. Konto</h3>
<p>Kółko z literą w prawym górnym rogu: <b>Projekty</b>, <b>Udostępnij</b> (praca razem z inną osobą), pobranie projektu jako plik, <b>Pomoc</b> i <b>Wyloguj</b>.</p>`,

  sv: `
<h3>1. Starta ett projekt</h3>
<ol>
  <li><b>Nytt</b> (översta raden) → välj <b>Tomt projekt</b>, <b>Från planritning</b> (bild, PDF eller DXF) eller <b>Exempel</b>.</li>
  <li>Har du en ritning? <b>Läs in planritning…</b> till vänster och sedan <b>Kalibrera skala</b>: klicka på två punkter i ritningen och skriv det verkliga avståndet.</li>
  <li>Projektnamnet skriver du bredvid logon. Projektet <b>sparas automatiskt i molnet</b> – statusen syns bredvid namnet.</li>
</ol>
<h3>2. Väggar, fönster, dörrar</h3>
<ul>
  <li><b>Vägg (W)</b>: klicka hörn för hörn, dubbelklick eller Esc avslutar. Du kan skriva längden på tangentbordet och trycka Enter.</li>
  <li><b>Dörr (D)</b> och <b>Fönster (O)</b>: klicka på en vägg. Markerat syns måtten till väggarna intill, och i panelen till höger ställer du in bredd, höjd, karmfärg, spröjs och form.</li>
  <li><b>Husets mått</b> ändrar du i panelen <b>Projekt</b> (klicka på en tom yta i planen).</li>
</ul>
<h3>3. Rum, trädgård, möbler</h3>
<ul>
  <li><b>Ytor och golv</b> (vänster): rum, altan, gräsmatta, tomt… Klicka hörnen och avsluta på första punkten.</li>
  <li><b>Möbler och föremål</b>: välj i biblioteket (det finns sökning) och klicka i planen. Skåp och sängar vänder sig själva med ryggen mot väggen och <b>fäster</b> mot väggar och mot varandra (Alt = utan fäste).</li>
  <li><b>R</b> vrider 90°, piltangenter flyttar 5 cm, <b>Ctrl+D</b> duplicerar, <b>Delete</b> tar bort, <b>Ctrl+Z</b> ångrar.</li>
</ul>
<h3>4. Övervåning och tak</h3>
<ol>
  <li>Panelen <b>Projekt</b> → <b>Övervåning och tak</b> → kryssa i <b>Sadeltak</b> och fyll i taklutning, stödbensvägg och höjder.</li>
  <li>Ovanför planen byter du <b>Bottenvåning / Övervåning</b>. Uppe syns bottenvåningen i grått, och väggar och möbler kapas automatiskt av snedtaket.</li>
  <li>Trappa: i trappans panel ställer du in sväng, räcke, <b>höjd till övervåningen</b>, fri höjd och med ett klick en öppning genom stödbensväggen.</li>
</ol>
<h3>5. Titta</h3>
<ul>
  <li><b>2D / 2D+3D / 3D</b> uppe till höger. I 3D: dra = rotera, höger knapp = flytta, hjul = zooma, <b>dubbelklick</b> = fokusera på ett föremål.</li>
  <li>Vylistan: <b>hela huset med tak / utan tak / bara bottenvåningen</b>. <b>Promenad</b> = gå runt i huset (WASD + mus).</li>
  <li><b>Bild PNG</b> sparar en bild av 3D-vyn.</li>
</ul>
<h3>6. Konto</h3>
<p>Cirkeln med en bokstav uppe till höger: <b>Projekt</b>, <b>Dela</b> (arbeta tillsammans med någon), ladda ner projektet som fil, <b>Hjälp</b> och <b>Logga ut</b>.</p>`,

  en: `
<h3>1. Start a project</h3>
<ol>
  <li><b>New</b> (top bar) → choose <b>Empty project</b>, <b>From a floor plan</b> (image, PDF or DXF) or <b>Example</b>.</li>
  <li>Got a plan? <b>Load floor plan…</b> on the left, then <b>Calibrate scale</b>: click two points on the drawing and type the real distance between them.</li>
  <li>Type the project name next to the logo. The project <b>saves itself to the cloud</b> – the status shows next to the name.</li>
</ol>
<h3>2. Walls, windows, doors</h3>
<ul>
  <li><b>Wall (W)</b>: click corner after corner, double-click or Esc to finish. You can type a length on the keyboard and press Enter.</li>
  <li><b>Door (D)</b> and <b>Window (O)</b>: click on a wall. When selected you see distances to the walls beside it, and in the right panel you set width, height, frame colour, sashes and top shape.</li>
  <li>Change the <b>house size</b> in the <b>Project</b> panel (click an empty spot on the plan).</li>
</ul>
<h3>3. Rooms, garden, furniture</h3>
<ul>
  <li><b>Areas and floors</b> (left): room, deck, lawn, plot… Click the corners and finish on the first point.</li>
  <li><b>Furniture and objects</b>: pick from the library (there is a search) and click on the plan. Cabinets and beds turn their back to the wall and <b>stick</b> to walls and to each other (Alt = no sticking).</li>
  <li><b>R</b> rotates 90°, arrow keys move 5 cm, <b>Ctrl+D</b> duplicates, <b>Delete</b> removes, <b>Ctrl+Z</b> undoes.</li>
</ul>
<h3>4. Upper floor and roof</h3>
<ol>
  <li><b>Project</b> panel → <b>Upper floor and roof</b> → tick <b>Gable roof</b> and fill in the pitch, knee wall and heights.</li>
  <li>Above the plan switch <b>Ground floor / Upper floor</b>. Upstairs the ground floor shows in grey, and walls and furniture are cut by the sloped ceiling automatically.</li>
  <li>Stairs: in the stairs panel set the turn, railing, <b>height to the upper floor</b>, headroom and, with one click, a passage through the knee wall.</li>
</ol>
<h3>5. Looking around</h3>
<ul>
  <li><b>2D / 2D+3D / 3D</b> top right. In 3D: drag = rotate, right button = pan, wheel = zoom, <b>double-click</b> = focus on an object.</li>
  <li>The view list: <b>whole house with roof / without roof / ground floor only</b>. <b>Walk</b> = walk through the house (WASD + mouse).</li>
  <li><b>PNG image</b> saves an image of the 3D view.</li>
</ul>
<h3>6. Account</h3>
<p>The circle with a letter, top right: <b>Projects</b>, <b>Share</b> (work together with someone), download the project as a file, <b>Help</b> and <b>Sign out</b>.</p>`,
};

export const helpHtml = () => HELP[getLang()] || HELP.sv;
