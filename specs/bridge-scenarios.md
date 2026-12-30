# Lokálny bridge

Scenáre používajú dočasné projekty a samostatný port. Po teste odpoj SSE, ukonči testovací server aj jeho správcu procesov a odstráň dočasné súbory.

## CLI a prístup

Spusti pomocníka a chybný príkaz. Potom spusti bridge v projekte bez konfigurácie dev-pm. Vyskúšaj povolený aj cudzí origin a požiadavky s platným, chybným a chýbajúcim tokenom.

Pomocník ani chybný príkaz nespustia server. Bridge načíta mapy projektu, počúva iba na `127.0.0.1` a token nevracia v odpovediach. Údaje modulov sprístupní len oprávneným požiadavkám.

## Stav, scenáre a reporty

Priprav modul so scenárom a s reportmi HTML a JSON. Porovnaj stav cez HTTP a SSE. Otvor scenár, report a súbor mimo adresára reportu.

Názvy, aliasy, stavy a počty výsledkov sa zhodujú. Scenár a report sa zobrazia. Prístup mimo adresára reportu je zamietnutý.

## Vývojový server

Spusti modul, over jeho dostupnosť, zopakuj štart, reštartuj ho a zastav. Skús zastaviť aj server spustený mimo dev-pm.

Reštart vytvorí nový proces. Bridge odmietne duplicitný štart aj zastavenie cudzieho procesu.

## Existujúci dev-pm

Nastav vlastný adresár modulov, obe import mapy a odkaz na `mf-controller/dev-pm`. Načítaj konfiguráciu cez dev-pm.

Názov modulu, alias, skupina, príkaz a port zodpovedajú projektu. Samotné načítanie nevytvorí token ani nespustí správcu procesov.

## Playwright a dostupnosť modulu

Vyskúšaj priamu aj zdieľanú inštaláciu Playwrightu, chýbajúci balík a starý report bez závislosti. Otestuj dostupnú vstupnú URL, vypnutý server a presmerovanie.

Playwright musí byť priamou závislosťou projektu a musí sa dať nájsť na disku. Odkaz na testy sa zobrazí len pri dostupnom scenári alebo HTML reporte. Bridge kontroluje iba lokálne adresy z mapy a nenasleduje presmerovania.

## Git a otvorenie projektu

Vytvor commit a zmeň súbor. Porovnaj HTTP a SSE odpovede s `git=1` aj bez neho. Zopakuj kontrolu mimo repozitára.

Vetva, krátky identifikátor commitu, počet zmien a rozdiel voči sledovanej vetve sa vrátia len na vyžiadanie. Projekt bez repozitára vráti `null`.

Spúšťač IDE nahraď testovacou funkciou. Vyskúšaj podporované aplikácie, neznámy projekt, nepovolenú aplikáciu a chýbajúci token. Spúšťač dostane iba cestu k registrovanému projektu po platnej požiadavke. Na macOS over aj odovzdanie cesty do IntelliJ IDEA cez `--args`. Pri dvoch otvorených projektoch musí kliknutie v riadku Notes aktivovať kartu Notes.

## Aktualizácia z Gitu

Použi iba dočasný lokálny repozitár a jeho klony. Over, že kontrola nových commitov nemení pracovné súbory a aktualizácia čistej vetvy posunie HEAD bez zlučovacieho commitu. Aj pri výsledku v cache znova skontroluj pripravené, nepripravené aj nesledované súbory. Over aj odlišnú históriu, chýbajúcu sledovanú vetvu, neznámy modul a požiadavku bez tokenu.

Pri preskočení ostane zachovaný HEAD aj obsah súborov. Po dokončení musia byť aktuálne údaje dostupné hneď.
