// Operational hosting, retention and transfer statements are validated by the route.
export function privacySections(language, details) {
  if (language === "de") {
    return [
      [
        "Zwecke und Rechtsgrundlagen",
        "Reentry stellt ein öffentliches Journal und persönliche Funktionen für Portfolios, Recherche und Artikel bereit. Wir verarbeiten die für angeforderte Kontofunktionen erforderlichen Daten auf Grundlage von Art. 6 Abs. 1 Buchst. b DSGVO. Die technische Bereitstellung, Fehlerbehebung und Absicherung des Dienstes beruhen auf Art. 6 Abs. 1 Buchst. f DSGVO. Unsere berechtigten Interessen sind ein zuverlässiger Betrieb, der Schutz von Konten und die Abwehr von Missbrauch. Die optionale Wiedergabe externer Videos beruht auf Ihrer Einwilligung nach Art. 6 Abs. 1 Buchst. a DSGVO.",
      ],
      ["Hosting und technische Bereitstellung", details.hosting.de],
      [
        "Kontakt per E-Mail",
        "Wenn Sie uns schreiben, verarbeiten wir Ihre E-Mail-Adresse, den Inhalt der Nachricht und die für die Antwort erforderlichen Angaben. Unser berechtigtes Interesse liegt in der Beantwortung allgemeiner Anfragen (Art. 6 Abs. 1 Buchst. f DSGVO). Datenschutzanfragen bearbeiten wir zur Erfüllung unserer gesetzlichen Pflichten (Art. 6 Abs. 1 Buchst. c DSGVO).",
      ],
      [
        "Verbindungs- und Sicherheitsdaten",
        "Beim Zugriff werden technisch erforderliche Verbindungsdaten verarbeitet, insbesondere IP-Adresse, angeforderte Ressource, Zeitpunkt und HTTP-Verbindungsdaten. Protokolle dienen dem Betrieb und der Fehleranalyse. Die Anwendung blendet Cookies und Autorisierungsheader in ihren konfigurierten Anfrageprotokollen aus. Begrenzungen von Anfragen verwenden vorübergehende Zähler. Die Registrierung verwendet zusätzlich einen aus der IP-Adresse abgeleiteten Hash zur Missbrauchsabwehr. Die Speicherfristen sind unten beschrieben.",
      ],
      [
        "Konto und gespeicherte Inhalte",
        "Für ein Konto werden Benutzername, Passwort- und Wiederherstellungsschlüssel-Hashes sowie Erstellungs- und Sitzungsdaten gespeichert. Bei aktivierten Passkeys kommen Kennung, öffentlicher Schlüssel, Gerätename, unterstützte Übertragungswege und technische Zähler hinzu. Zu Ihren gespeicherten Inhalten können Positionen, Kauflose, Gebühren, Verkäufe, Berechnungseinstellungen, Watchlists, Chartansichten und Anmerkungen, Recherchenotizen, Szenarien und Belege gehören. Autorinnen und Autoren können Entwürfe, Übersetzungen und Medien speichern. Diese Verarbeitung ermöglicht die von Ihnen genutzten Kontofunktionen.",
      ],
      [
        "Erforderliche Angaben und Ihre Wahl",
        "Benutzername und Passwort sind für die Erstellung eines Kontos erforderlich. Wenn Sie diese Angaben zurückhalten, kann kein Konto angelegt werden. Öffentliche Journalartikel können Sie ohne Konto lesen. Weitere Inhalte geben Sie entsprechend den gewählten Funktionen ein. Ein eigener API-Schlüssel und die Aktivierung der betreffenden Funktion sind Voraussetzungen für KI-Anfragen über einen ausgewählten Anbieter. Die Verbindung eines MCP-Clients ist optional. Fehlende Angaben oder Freigaben können die jeweilige Funktion verhindern.",
      ],
      [
        "Marktdaten und Recherchequellen",
        "Suchbegriffe, Wertpapierkennungen und Unternehmensnamen können über unseren Server an Yahoo Finance, SEC EDGAR, GDELT und weitere verwendete Datenquellen gesendet werden. Makrodaten und öffentliche politische Offenlegungen werden unter anderem von FRED, GitHub und Hugging Face bezogen. Wikimedia Commons unterstützt die Bildsuche, Models.dev liefert Modellmetadaten. Bei aktivierter Hintergrundsammlung können Namen und Symbole gespeicherter Positionen automatisch zur Beschaffung öffentlicher Belege verwendet werden. Die zugehörigen Mengen und Einstandskosten werden dieser Sammlung nicht mitgegeben.",
      ],
      [
        "Optionale KI-Funktionen",
        "Bei einer von Ihnen angeforderten oder aktivierten KI-Aufgabe erhält der ausgewählte API-Anbieter Google Gemini, Anthropic oder OpenAI die zusammengestellte Anfrage. Sie kann Artikeltext, ausgewählte Passagen, eigene Notizen, Recherchebelege, Chartdaten, Anmerkungen und Szenarien enthalten. Das dient der angeforderten Erstellung, Übersetzung oder Analyse. API-Schlüssel werden verschlüsselt gespeichert und für Anfragen an den jeweiligen Anbieter verwendet. Aufgaben können die genaue Eingabe, Kontext, Ergebnis, Modell, Zeitpunkte und Nutzungs- beziehungsweise Kostenangaben speichern. Sie können KI-Funktionen deaktivieren und gespeicherte Anbieterzugänge entfernen. Bereits übermittelte Anfragen können dadurch nicht zurückgerufen werden. Die Verarbeitung beim Anbieter richtet sich zusätzlich nach dessen Bedingungen.",
      ],
      [
        "Veröffentlichte Artikel und Medien",
        "Durch die Veröffentlichung werden die freigegebenen Sprachfassungen, der öffentliche Autorenname, Quellen, Medien und zugeordnete Szenarien öffentlich abrufbar. Leser und Suchdienste können diese Inhalte speichern oder weiterverarbeiten. Öffentliche URLs können zur Aktualisierung von Suchindizes an IndexNow übermittelt werden. Das Zurückziehen einer Veröffentlichung sperrt die öffentlichen Journalrouten für deren Ausgaben. Gespeicherte Ausgaben und unabhängig angelegte private Szenariokopien bleiben dabei erhalten. Eine Löschung bei Dritten erfordert gegebenenfalls eine gesonderte Anfrage.",
      ],
      [
        "Cookies und Speicher im Browser",
        "Das Sitzungscookie __Host-reentry ist bis zu 30 Tage gültig. Serverseitig endet die Nutzbarkeit einer Sitzung nach sieben Tagen Inaktivität. Das Passkey-Cookie __Host-reentry_challenge ist fünf Minuten gültig. Beide Cookies sind im HTTPS-Betrieb als Secure, HttpOnly und SameSite Strict konfiguriert. reentry-journal-language speichert die Sprachwahl bis zu einem Jahr. Sprache, Farbschema und reduzierte Bewegung werden auch im lokalen Browserspeicher gehalten, bis Sie diese Daten löschen oder überschreiben. Der Sitzungsspeicher unterstützt die Wiederherstellung von Chartarbeit und der zuletzt geöffneten Ansicht. Diese Speicherzugriffe dienen Anmeldung, Sicherheit und den von Ihnen gewählten Darstellungs- und Arbeitsfunktionen. Das Löschen oder Blockieren kann deren Nutzung beeinträchtigen.",
      ],
      [
        "Externe Bilder und Videowiedergabe",
        "Asset-Logos werden direkt von Parqet geladen. Politikerporträts können direkt von unitedstates.github.io geladen werden. Dabei erhalten die jeweiligen Dienste Ihre IP-Adresse und technische Anfragedaten sowie die angeforderte Bildkennung. Diese Einbindungen unterstützen die Darstellung und Zuordnung der angezeigten Inhalte auf Grundlage der oben genannten Bereitstellungsinteressen. Wenn Sie einen eingebetteten Videoplayer aktivieren, wird eine Verbindung zu youtube-nocookie.com hergestellt. YouTube verarbeitet dabei technische Verbindungs- und gegebenenfalls Wiedergabedaten. Für die optionale Aktivierung gilt die oben genannte Einwilligungsgrundlage. Mit der Schaltfläche zum Entfernen beenden Sie den aktuellen eingebetteten Player. Für bereits übermittelte Daten gelten die Datenschutzbedingungen von YouTube.",
      ],
      [
        "Verbundene MCP-Clients",
        "Wenn Sie einen MCP-Client verbinden, werden Clientname, registrierte Rückrufadressen, Kontozuordnung, Freigaben und Autorisierungsdaten verarbeitet. Sie bestimmen die Freigabe im Browser. Der Client kann im freigegebenen Umfang beispielsweise Positionsmengen, Einstandskosten, Kauflose, Recherchenotizen und Szenarien abrufen. Eine zusätzliche Freigabe durch ein berechtigtes Autorenkonto ermöglicht das Erstellen, Bearbeiten und Veröffentlichen von Artikeln. Abgerufene Inhalte gelangen an den verbundenen Client und können dort nach dessen eigenen Bedingungen verarbeitet werden. Der MCP-Dienst speichert Tokens als Hashwerte und verschlüsselt die delegierte Reentry-Sitzung. Zugriffstoken gelten 15 Minuten, neu ausgestellte Refresh-Token bis zu 30 Tage. Der Dienst prüft die Reentry-Sitzung bei Kontoanfragen erneut. OAuth-Widerruf oder das Beenden der zugrunde liegenden Reentry-Sitzung unterbinden weitere nutzbare Kontozugriffe über diese Freigabe.",
      ],
      [
        "Speicherung und Löschung",
        details.retention.de +
          " Das Entfernen eines Recherche-Assets blendet es aus und deaktiviert dessen geplante Aufgaben. Das Entfernen eines Bibliotheksbildes archiviert den Eintrag. Diese Aktionen erhalten weitere zugehörige Datensätze. Noch nie veröffentlichte Entwürfe und einzelne gespeicherte Quellen können über die vorhandenen Funktionen gelöscht werden. Portfolio- und Rechercheexporte stehen im Konto zur Verfügung. Weitergehende Auskunfts- oder Löschanfragen können Sie an die unten genannte Kontaktadresse richten.",
      ],
      [
        "Verarbeitung außerhalb des Europäischen Wirtschaftsraums",
        details.transfers.de,
      ],
      [
        "Ihre Datenschutzrechte",
        "Unter den gesetzlichen Voraussetzungen können Sie Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung und Datenübertragbarkeit verlangen. Bei einer Verarbeitung aufgrund berechtigter Interessen können Sie aus Gründen Ihrer besonderen Situation Widerspruch einlegen. Eine Einwilligung können Sie jederzeit mit Wirkung für die Zukunft widerrufen. Die Rechtmäßigkeit der vorherigen Verarbeitung bleibt davon unberührt. Für Anfragen und einen Widerruf erreichen Sie uns unter " +
          details.email +
          ". Zur Bearbeitung kann eine angemessene Prüfung Ihrer Identität erforderlich sein. Sie können sich bei einer Datenschutzaufsichtsbehörde beschweren, insbesondere an Ihrem gewöhnlichen Aufenthaltsort, Ihrem Arbeitsplatz oder am Ort eines vermuteten Verstoßes. Reentry trifft keine ausschließlich automatisierten Entscheidungen über Sie mit rechtlicher oder vergleichbar erheblicher Wirkung im Sinne von Art. 22 DSGVO.",
      ],
    ];
  }
  return [
    [
      "Purposes and legal bases",
      "Reentry provides a public Journal and personal portfolio, research and writing features. Processing necessary to provide the account functions you request is based on Article 6(1)(b) GDPR. Technical delivery, troubleshooting and protection of the service are based on Article 6(1)(f) GDPR. Our legitimate interests are reliable operation, account protection and prevention of abuse. Optional external video playback is based on your consent under Article 6(1)(a) GDPR.",
    ],
    ["Hosting and service delivery", details.hosting.en],
    [
      "Contact by email",
      "When you write to us, we process your email address, your message and the information needed to reply. Answering general enquiries is a legitimate interest under Article 6(1)(f) GDPR. We handle requests about data protection rights to fulfil our legal obligations under Article 6(1)(c) GDPR.",
    ],
    [
      "Connection and security data",
      "Access involves processing the connection data needed to deliver the service, including IP address, requested resource, time and HTTP connection information. Logs support operation and troubleshooting. The application's configured request logs redact cookies and authorization headers. Request limits use temporary counters. Registration also uses an IP-derived hash to prevent abuse. Retention arrangements are described below.",
    ],
    [
      "Accounts and saved content",
      "Account records include a username, password and recovery-key hashes, and creation and session data. Enrolling a passkey adds its credential identifier, public key, device name, supported transports and technical counters. Your saved content can include holdings, purchase lots, fees, sales, calculation settings, watchlists, chart views and annotations, research notes, scenarios and evidence. Authors can save drafts, translations and media. This processing supplies the account functions you use.",
    ],
    [
      "Required information and your choices",
      "A username and password are required to create an account. Withholding them prevents account creation. Public Journal articles are available without an account. You supply further content according to the features you choose. Your own API key and activation of the relevant feature are required for AI requests to a selected provider. Connecting an MCP client is optional. Withholding the relevant information or permission can prevent use of that feature.",
    ],
    [
      "Market data and research sources",
      "Search terms, asset identifiers and company names can be sent through our server to Yahoo Finance, SEC EDGAR, GDELT and other data sources in use. Macro data and public political disclosures are obtained from sources including FRED, GitHub and Hugging Face. Wikimedia Commons supports image search, and Models.dev supplies model metadata. When background collection is enabled, saved holding names and symbols can automatically be used to collect public evidence. Their quantities and acquisition costs are excluded from that collection.",
    ],
    [
      "Optional AI features",
      "For an AI task you request or enable, the selected Google Gemini, Anthropic or OpenAI API receives the assembled request. It can contain manuscript text, selected passages, your notes, research evidence, chart data, annotations and scenarios. This supports the requested drafting, translation or analysis. API keys are encrypted in storage and used to contact the relevant provider. Tasks can retain the exact input, context, result, model, timestamps and usage or cost information. You can disable AI features and remove saved provider credentials. This cannot recall requests already transmitted. The provider's processing is also governed by its own terms.",
    ],
    [
      "Published articles and media",
      "Publishing makes the approved language editions, public author name, sources, media and mapped scenarios publicly accessible. Readers and search services can save or further process this material. Public URLs can be sent to IndexNow to update search indexes. Unpublishing hides the article's editions from public Journal routes while retaining stored editions and independently created private scenario copies. Removal by third parties may require a separate request.",
    ],
    [
      "Cookies and browser storage",
      "The __Host-reentry session cookie is valid for up to 30 days. Server-side session access ends after seven days of inactivity. The __Host-reentry_challenge passkey cookie is valid for five minutes. Both use Secure, HttpOnly and SameSite Strict settings over HTTPS. reentry-journal-language remembers the selected language for up to one year. Language, theme and reduced-motion choices also remain in local browser storage until you clear or replace them. Session storage supports recovery of chart work and the last opened view. These storage operations support sign-in, security and the display and workspace functions you select. Clearing or blocking them can affect those functions.",
    ],
    [
      "External images and video playback",
      "Asset logos load directly from Parqet. Politician portraits can load directly from unitedstates.github.io. Those services receive your IP address, technical request data and the requested image identifier. These integrations support presentation and identification of displayed content under the service-delivery interests described above. Activating an embedded video player connects to youtube-nocookie.com. YouTube then processes technical connection data and potentially playback data. The consent basis described above applies to this optional activation. The remove-player button ends the current embedded player. YouTube handles data already transmitted under its privacy terms.",
    ],
    [
      "Connected MCP clients",
      "Connecting an MCP client involves its name, registered callback addresses, account association, approved scopes and authorization data. You choose the approval in your browser. Within the approved scope, the client can retrieve information such as holding quantities, acquisition costs, purchase lots, research notes and scenarios. Additional approval from an eligible author account permits article creation, editing and publication. Retrieved information reaches the connected client and can be processed there under its own terms. The MCP service stores token hashes and encrypts the delegated Reentry session. Access tokens last 15 minutes, and newly issued refresh tokens last up to 30 days. Account requests recheck the Reentry session. OAuth revocation or ending the underlying Reentry session prevents further usable account access through that grant.",
    ],
    [
      "Retention and deletion",
      details.retention.en +
        " Removing a research asset hides it and disables its scheduled tasks. Removing a library image archives its entry. Each action preserves other associated records. Never-published drafts and individual saved sources can be deleted through the available controls. Portfolio and research exports are available in your account. Further access or erasure requests can be sent to the contact address below.",
    ],
    ["Processing outside the European Economic Area", details.transfers.en],
    [
      "Your data protection rights",
      "Subject to the applicable legal conditions, you can request access, rectification, erasure, restriction of processing and data portability. You can object to processing based on legitimate interests for reasons relating to your particular situation. You can withdraw consent at any time for future processing. Withdrawal leaves the lawfulness of earlier processing unaffected. Send requests and withdrawals to " +
        details.email +
        ". Handling a request may require a proportionate identity check. You can complain to a data protection supervisory authority, particularly where you habitually reside, work or believe an infringement occurred. Reentry does not make solely automated decisions about you with legal or similarly significant effects within the meaning of Article 22 GDPR.",
    ],
  ];
}
