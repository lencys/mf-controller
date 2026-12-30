# MF Controller

Použi dočasný projekt a samostatný kontext Chromia. Po skúške zavri prehliadač, ukonči testovacie servery a odstráň dočasné súbory.

## MF-01 Prepisy pred obnovením

Ulož dve adresy a jednu vypni. Druhú zmeň a vráť späť. Vyskúšaj neplatný záznam, odstránenie a hromadnú zmenu.

Indikátor zmien reaguje na rozdiel oproti načítanej mape. Mapa sa zmení až po obnovení. Ostatné kľúče v úložisku ostanú zachované.

## MF-02 Samostatný projekt Vite

Otvor projekt bez WJ Elements s `bridge: false` a prázdnym úložiskom. Pridaj všetky adresy, vypni ich a znova zapni. Obnov stránku, vypni Notes a znova ju obnov. Nakoniec zmaž všetky prepisy.

Pred prvým modulom vznikne jedna aktívna mapa so zachovanými `scopes`. Najprv sa lokálne načítajú Notes aj Parcels, potom iba Parcels. Po zmazaní prepisov sa oba moduly vrátia na pôvodné adresy. Panel sa nepripája na port služby bridge.

## MF-03 Produkčný build

Zostav projekt s existujúcou mapou, vlastným `base` a samostatným HTML pre panel. Otvor oba varianty. Vyskúšaj nepovolenú doménu aj nedostupné úložisko. Zopakuj build s vypnutým pluginom.

Bežný index zostane bez panela. Na nepovolenej doméne a pri nedostupnom úložisku sa použijú pôvodné adresy. Vypnutý plugin nevytvorí žiadne súbory.

## MF-04 Automatické spustenie

Zapni `bridge.autoStart`, použi dočasný konfiguračný súbor a nechaj Vite vybrať port. Zadaj testovací token, pripoj panel, obnov stránku a ukonči Vite.

Bridge povolí skutočný origin servera Vite a po obnovení sa panel znova pripojí. Token sa neobjaví v HTML. Po ukončení Vite už bridge neodpovedá.

## MF-05 Téma panela

Na svetlej stránke prepni panel na tmavú tému a obnov stránku. V nastaveniach vyber automatickú tému a zmeň vzhľad stránky.

Ručná voľba zostane uložená. V automatickom režime panel aj otvorený dialóg preberú tému stránky. Štýly panela ostanú v Shadow DOM. V oboch témach skontroluj žltú hviezdičku obľúbeného modulu aj po prejdení myšou, čitateľnosť stavu bežiaceho servera a rovnaké odsadenie textu zľava a šípky sprava vo filtroch aj nastaveniach.

Otvor **Výsledky z Playwrightu** s témou **System** a prepni stránku medzi svetlou a tmavou témou. Pozadie reportu sa zmení spolu s dialógom. Over čitateľnosť riadkov aj pri ručnej voľbe **Light** a **Dark** v reporte.

## MF-06 Jazyk, minimalizácia a skratky

V českom prehliadači nastav stránke `lang="sk"`. Potom v paneli vyber nemčinu a angličtinu. Stlač `Ctrl + Shift + .`, počkaj na zasunutie panela a klikni na logo v rohu. Skús skratku pri písaní aj po jej vypnutí.

Panel preberie jazyk stránky a zapamätá si ručnú voľbu. Po kliknutí na logo sa znova zobrazí. Pri písaní a po vypnutí skratky na ňu nereaguje.

## MF-07 Profily, úložisko a mapa importov

Vyber **Len táto karta**, pridaj obe adresy a vypni Notes. Ulož profil, zmaž prepisy a obnov ich z profilu. Porovnaj pôvodnú mapu, výslednú mapu a zmeny. Obnov stránku a otvor druhú kartu v tom istom kontexte. Vráť sa k trvalému uloženiu a odstráň profil.

Profil zachová aj vypnuté Notes. Po obnovení sa lokálne načíta iba Parcels. Pravidlá `scopes` sa nezmenia. Druhá karta aj trvalé úložisko si ponechajú pôvodnú mapu.

## MF-08 Obľúbené moduly, Git, IDE a testovanie

Označ Parcels hviezdičkou a po zmene poradia klikni na ikonu hneď za názvom Notes. Over, že otvorí projekt v predvolenom IntelliJ IDEA a v stĺpci lokálneho servera sa ikona nezobrazuje. Potom zapni Git a testovanie a vyber VS Code. Over, že sa pri oboch moduloch hneď zobrazí ikona VS Code a ostane tam aj po obnovení stránky. Otvor scenár a projekt. Zopakuj načítanie bez nainštalovaného Playwrightu.

Obľúbený modul ostane prvý. Git sa načíta až po zapnutí. Požiadavka na otvorenie projektu obsahuje iba identifikátor modulu a voľbu IDE. Bez Playwrightu sa nezobrazí stĺpec testovania ani odkaz na starý report.

## MF-09 Spustenie a kontrola dostupnosti

V simulácii oneskor odpoveď servera. Vyskúšaj blesk pri úspešnom aj neúspešnom štarte. Obnov stránku cez panel s jedným nedostupným modulom. V upozornení vyskúšaj zvlášť spustenie servera a vypnutie prepisu. Zadaj lokálnu adresu mimo vývojovej mapy.

Prepis sa zapne až po úspešnej odpovedi servera. Chyba štartu nezmení mapu. Vypnutie nedostupného modulu zachová funkčné prepisy. Panel vlastnú adresu neodošle na bridge ani neponúkne jej spustenie.

## MF-10 Aktualizácie z Gitu

Zapni Git a porovnaj lokálne zmeny s počtom dostupných commitov. Skontroluj nové commity, aktualizuj Notes a zadaj filter. Hromadnú akciu najprv zruš a potom potvrď.

Po kontrole rozbaľ **Podrobnosti**. Over počet nových commitov pri každom čistom projekte, stav **Aktuálne** pri zhodných vetvách a dôvod pri lokálnych zmenách, rozdielnej histórii alebo zlyhaní kontroly.

Šípka ↙ sa zobrazí len pri projektoch, ktoré majú nové commity, čistý pracovný strom a dajú sa posunúť dopredu. Po poslednej aktualizácii zmizne aj z hlavičky. Kontrola cez oblak zostane dostupná.

Zrušenie nič nezmení. Po potvrdení sa spracujú aj projekty mimo filtra. Prehľad odlíši aktualizované, aktuálne, preskočené a neúspešné projekty. Zlyhanie jedného nezastaví ostatné. S vypnutým Gitom sa akcie nezobrazia.
