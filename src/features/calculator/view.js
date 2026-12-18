import { themePicker } from "../../shared/theme.js";
import { legalLinks } from "../../shared/legal-links.js";
import { brandMark } from "../../shared/brand.js";
import {
  calculatorExample,
  calculatorFields,
  calculatorEstimate,
} from "./model.js";

export const calculatorCopy = {
  en: {
    title: "After-tax stock buyback calculator · Reentry",
    heading: "After-tax stock buyback calculator",
    description:
      "Calculate the maximum stock repurchase price after estimated tax and fees. Model the same number of shares or a larger position, with a worked example and formulas.",
    intro:
      "Enter a sale and estimate the highest price at which the remaining cash buys the same number of shares, or more.",
    language: "Calculator language",
    navigation: "Public navigation",
    main: "Skip to calculator",
    inputs: "Your calculation",
    currency: "Currency for every amount",
    quantity: "Shares sold",
    purchasePrice: "Purchase price per share",
    purchaseFee: "Purchase fee allocated to these shares",
    salePrice: "Sale price per share",
    saleFee: "Total sale fee",
    buybackFee: "Total buyback fee",
    taxRate: "Illustrative effective tax rate (%)",
    allowance: "Remaining allowance for this sale",
    losses: "Eligible loss offset for this sale",
    extraShares: "Extra shares wanted (%)",
    whole: "Round the target up to whole shares",
    taxHelp:
      "20% is an example. Enter the effective rate for your sale. Allowances and eligible losses are your assumptions.",
    amountHelp:
      "Use one currency throughout. The purchase fee is the total allocated to the shares being sold.",
    submit: "Calculate repurchase price",
    reset: "Reset example",
    javascript:
      "Enable JavaScript to change the calculation. The worked example and formulas below are available here.",
    privacy:
      "Entered amounts stay in this browser page. The ceiling updates as you type.",
    result: "Repurchase ceiling",
    pendingResult: "Update the highlighted input to calculate a new ceiling.",
    atOrBelow: "Buy back at or below",
    target: "Target share quantity",
    drop: "Required decline from sale price",
    tax: "Estimated tax",
    gain: "Gain before offsets",
    basis: "Cost basis including purchase fee",
    proceeds: "Gross sale proceeds",
    cash: "Cash after sale fee and estimated tax",
    available: "Available for shares after repurchase fee",
    usedLoss: "Loss offset applied",
    usedAllowance: "Allowance applied",
    belowCent:
      "The cash cannot buy this quantity at a positive price in whole cents.",
    resultHelp:
      "The ceiling rounds down to the nearest cent. The percentage measures the price decline needed to buy the target share quantity.",
    estimateHelp:
      "This is a cash and share-count estimate. Prices, spreads and actual tax settlement affect execution. A price reaching the ceiling is a market assumption.",
    methodology: "How the calculation works",
    example: "Worked example",
    exampleText:
      "Sell 100 shares at €150 after buying them at €100 per share, with no purchase fee, a €1 sale fee and a €1 repurchase fee. At an illustrative 20% effective rate, with no allowance or loss offset, estimated tax is €999.80. Cash after the sale is €13,999.20. After the repurchase fee, €13,998.20 buys 100 shares at €139.98 or lower, a 6.68% decline from the sale price.",
    formulas: [
      ["Cost basis", "Shares sold × purchase price + allocated purchase fee"],
      ["Gain", "Shares sold × sale price − sale fee − cost basis"],
      [
        "Taxable gain",
        "Maximum of zero and gain − applied loss offset − applied allowance",
      ],
      [
        "Estimated tax",
        "Taxable gain × entered effective rate ÷ 100, rounded to cents",
      ],
      [
        "Cash available for shares",
        "Gross sale proceeds − sale fee − estimated tax − repurchase fee",
      ],
      [
        "Target quantity",
        "Shares sold × (1 + extra shares percentage ÷ 100), rounded up in whole-share mode",
      ],
      [
        "Repurchase ceiling",
        "Cash available for shares ÷ target quantity, rounded down to cents",
      ],
      ["Required decline", "(1 − repurchase ceiling ÷ sale price) × 100"],
    ],
    assumptionsTitle: "Inputs and assumptions",
    assumptions: [
      "This page models one purchase lot and one sale. Enter the purchase cost and allocated purchase fee for the quantity being sold. The portfolio workspace supports separate dated purchase lots and FIFO sales.",
      "Losses offset positive gains first, followed by the remaining allowance. Each is capped at the gain still available. A loss produces zero estimated tax in this calculation.",
      "Every amount uses the selected currency. Prices can include fractions of a cent. The repurchase ceiling uses whole cents for EUR, USD and GBP. Add expected execution costs to the relevant fee.",
      "An extra-share target of 5% means 105 shares for each 100 sold. Whole-share mode rounds that target up. Share-count changes and the displayed price decline describe different quantities.",
      "The effective tax rate and offsets are entered assumptions. The result uses those numbers without determining country rules, exemptions, fund treatment or later tax on the repurchased shares.",
    ],
    workspace: "Open your portfolio workspace",
    workspaceHelp:
      "Keep dated purchase lots, sale records and repurchase plans together in your account.",
    journal: "Read the Journal",
    errorPrefix: "Check",
    errors: {
      number: "Enter a finite number.",
      range: "Enter a value within the field’s minimum and maximum.",
      precision:
        "Use the precision shown by this field: up to eight decimals for shares, four for prices, and two for fees and offsets.",
      currency: "Choose EUR, USD or GBP.",
      size: "Reduce the amounts or quantity so that cent amounts stay within numerical precision.",
      funds:
        "The sale must leave cash after the sale fee, estimated tax and repurchase fee. Check these values.",
    },
  },
  de: {
    title: "Aktien-Wiedereinstiegsrechner nach Steuern · Reentry",
    heading: "Aktien-Wiedereinstiegsrechner nach Steuern",
    description:
      "Berechnen Sie den maximalen Rückkaufkurs nach geschätzten Steuern und Gebühren. Für dieselbe oder eine höhere Aktienzahl, mit Rechenbeispiel und Formeln.",
    intro:
      "Tragen Sie einen Verkauf ein und berechnen Sie den höchsten Kurs, zu dem der verbleibende Erlös dieselbe oder eine größere Aktienzahl finanziert.",
    language: "Sprache des Rechners",
    navigation: "Öffentliche Navigation",
    main: "Zum Rechner springen",
    inputs: "Ihre Berechnung",
    currency: "Währung für alle Beträge",
    quantity: "Verkaufte Aktien",
    purchasePrice: "Kaufkurs je Aktie",
    purchaseFee: "Diesen Aktien zugeordnete Kaufgebühr",
    salePrice: "Verkaufskurs je Aktie",
    saleFee: "Gesamte Verkaufsgebühr",
    buybackFee: "Gesamte Rückkaufgebühr",
    taxRate: "Beispielhafter effektiver Steuersatz (%)",
    allowance: "Verbleibender Freibetrag für diesen Verkauf",
    losses: "Anrechenbarer Verlust für diesen Verkauf",
    extraShares: "Gewünschte zusätzliche Aktien (%)",
    whole: "Zielmenge auf ganze Aktien aufrunden",
    taxHelp:
      "20 % dienen als Rechenbeispiel. Tragen Sie den effektiven Satz für Ihren Verkauf ein. Freibetrag und anrechenbare Verluste sind Ihre Annahmen.",
    amountHelp:
      "Verwenden Sie durchgehend dieselbe Währung. Die Kaufgebühr ist der gesamte Anteil für die verkauften Aktien.",
    submit: "Rückkaufkurs berechnen",
    reset: "Beispiel zurücksetzen",
    javascript:
      "Aktivieren Sie JavaScript, um die Berechnung zu ändern. Das Rechenbeispiel und die Formeln stehen unten zur Verfügung.",
    privacy:
      "Eingegebene Beträge bleiben auf dieser Browserseite. Der Höchstkurs wird bei jeder Eingabe aktualisiert.",
    result: "Maximaler Rückkaufkurs",
    pendingResult:
      "Korrigieren Sie das markierte Feld, um einen neuen Höchstkurs zu berechnen.",
    atOrBelow: "Zu diesem Kurs oder darunter zurückkaufen",
    target: "Angestrebte Aktienzahl",
    drop: "Erforderlicher Rückgang vom Verkaufskurs",
    tax: "Geschätzte Steuer",
    gain: "Gewinn vor Verrechnung",
    basis: "Anschaffungskosten einschließlich Kaufgebühr",
    proceeds: "Bruttoverkaufserlös",
    cash: "Erlös nach Verkaufsgebühr und geschätzter Steuer",
    available: "Für Aktien verfügbar nach Rückkaufgebühr",
    usedLoss: "Angerechneter Verlust",
    usedAllowance: "Angerechneter Freibetrag",
    belowCent:
      "Der Erlös reicht für diese Aktienzahl zu keinem positiven Kurs in ganzen Cent aus.",
    resultHelp:
      "Der Höchstkurs wird auf ganze Cent abgerundet. Der Prozentsatz zeigt den erforderlichen Kursrückgang für die gewünschte Aktienzahl.",
    estimateHelp:
      "Die Berechnung schätzt den verfügbaren Erlös und die Aktienzahl. Kurse, Spreads und die tatsächliche Steuerabrechnung beeinflussen die Ausführung. Das Erreichen des Höchstkurses ist eine Marktannahme.",
    methodology: "So funktioniert die Berechnung",
    example: "Rechenbeispiel",
    exampleText:
      "Sie verkaufen 100 Aktien zu 150 € nach einem Kauf zu 100 € je Aktie, ohne Kaufgebühr und mit jeweils 1 € Verkaufs- und Rückkaufgebühr. Bei einem beispielhaften effektiven Satz von 20 % ohne Freibetrag oder Verlustverrechnung beträgt die geschätzte Steuer 999,80 €. Nach dem Verkauf bleiben 13.999,20 €. Nach der Rückkaufgebühr finanzieren 13.998,20 € insgesamt 100 Aktien zu 139,98 € oder weniger. Das entspricht einem Rückgang von 6,68 % gegenüber dem Verkaufskurs.",
    formulas: [
      [
        "Anschaffungskosten",
        "Verkaufte Aktien × Kaufkurs + zugeordnete Kaufgebühr",
      ],
      [
        "Gewinn",
        "Verkaufte Aktien × Verkaufskurs − Verkaufsgebühr − Anschaffungskosten",
      ],
      [
        "Steuerpflichtiger Gewinn",
        "Maximum aus null und Gewinn − angerechnetem Verlust − angerechnetem Freibetrag",
      ],
      [
        "Geschätzte Steuer",
        "Steuerpflichtiger Gewinn × eingegebener effektiver Satz ÷ 100, auf Cent gerundet",
      ],
      [
        "Für Aktien verfügbar",
        "Bruttoverkaufserlös − Verkaufsgebühr − geschätzte Steuer − Rückkaufgebühr",
      ],
      [
        "Zielmenge",
        "Verkaufte Aktien × (1 + zusätzliche Aktien in Prozent ÷ 100), bei ganzen Aktien aufgerundet",
      ],
      [
        "Maximaler Rückkaufkurs",
        "Für Aktien verfügbarer Erlös ÷ Zielmenge, auf ganze Cent abgerundet",
      ],
      [
        "Erforderlicher Rückgang",
        "(1 − maximaler Rückkaufkurs ÷ Verkaufskurs) × 100",
      ],
    ],
    assumptionsTitle: "Eingaben und Annahmen",
    assumptions: [
      "Diese Seite berechnet einen Kaufposten und einen Verkauf. Geben Sie Kaufkurs und anteilige Kaufgebühr für die verkaufte Menge ein. Im Portfolio können Sie getrennte datierte Kaufposten und Verkäufe nach FIFO verwalten.",
      "Verluste werden zuerst mit positiven Gewinnen verrechnet, anschließend der verbleibende Freibetrag. Beide sind auf den jeweils verbleibenden Gewinn begrenzt. Bei einem Verlust beträgt die geschätzte Steuer in dieser Berechnung null.",
      "Alle Beträge verwenden die gewählte Währung. Kurse können Bruchteile eines Cent enthalten. Der Rückkaufkurs wird für EUR, USD und GBP auf ganze Cent abgerundet. Ergänzen Sie erwartete Ausführungskosten bei der jeweiligen Gebühr.",
      "Ein Ziel von 5 % zusätzlichen Aktien bedeutet 105 Aktien für jeweils 100 verkaufte. Bei ganzen Aktien wird die Zielmenge aufgerundet. Die Änderung der Aktienzahl und der angezeigte Kursrückgang beschreiben unterschiedliche Größen.",
      "Der effektive Steuersatz und die Verrechnung sind eingegebene Annahmen. Die Rechnung verwendet diese Zahlen, ohne Länderregeln, Befreiungen, Fondsbesteuerung oder spätere Steuern auf die zurückgekauften Aktien zu bestimmen.",
    ],
    workspace: "Portfolio öffnen",
    workspaceHelp:
      "Verwalten Sie datierte Kaufposten, Verkaufsbelege und Wiedereinstiegspläne gemeinsam in Ihrem Konto.",
    journal: "Journal lesen",
    errorPrefix: "Prüfen Sie",
    errors: {
      number: "Geben Sie eine endliche Zahl ein.",
      range:
        "Geben Sie einen Wert zwischen dem Mindest- und Höchstwert des Feldes ein.",
      precision:
        "Verwenden Sie die Genauigkeit des Feldes: bis zu acht Nachkommastellen für Aktien, vier für Kurse und zwei für Gebühren und Verrechnungsbeträge.",
      currency: "Wählen Sie EUR, USD oder GBP.",
      size: "Verringern Sie Beträge oder Menge, damit Centbeträge innerhalb der numerischen Genauigkeit bleiben.",
      funds:
        "Nach Verkaufsgebühr, geschätzter Steuer und Rückkaufgebühr muss Erlös verbleiben. Prüfen Sie diese Werte.",
    },
  },
};

export function calculatorResultView({ input, sale, ceiling }, language) {
  const t = calculatorCopy[language];
  const locale = language === "de" ? "de-DE" : "en-GB";
  const money = (value) =>
    new Intl.NumberFormat(locale, {
      style: "currency",
      currency: input.currency,
    }).format(value);
  const number = (value) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: 8 }).format(value);
  const rows = [
    [t.target, number(ceiling.qty)],
    [
      t.drop,
      new Intl.NumberFormat(locale, {
        maximumFractionDigits: 2,
        minimumFractionDigits: 2,
      }).format(ceiling.drop) + "%",
    ],
    [t.basis, money(sale.basis)],
    [t.proceeds, money(sale.proceeds)],
    [t.gain, money(sale.gain)],
    [t.usedLoss, money(sale.usedLoss)],
    [t.usedAllowance, money(sale.usedAllowance)],
    [t.tax, money(sale.tax)],
    [t.cash, money(sale.cash)],
    [t.available, money(sale.cash - sale.buyFee)],
  ];
  return `<h2 id="calculator-result-heading">${t.result}</h2><p class="calculator-result-label">${t.atOrBelow}</p><p class="calculator-price">${money(ceiling.price)}</p>${ceiling.price === 0 ? `<p class="calculator-warning">${t.belowCent}</p>` : ""}<dl>${rows.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl><p class="calculator-note">${t.resultHelp}</p>`;
}

export function calculatorBody(language) {
  const t = calculatorCopy[language];
  const path = "/buyback-calculator";
  const heading = t.heading.replace(
    "Wiedereinstiegsrechner",
    "Wiedereinstiegs&shy;rechner",
  );
  const field = ({ key, min, max, step }) =>
    `<label class="calculator-field" for="calc-${key}"><span>${t[key]}</span><input id="calc-${key}" data-field="${key}" type="number" inputmode="decimal" min="${min}" max="${max}" step="${step}" value="${calculatorExample[key]}" required${key === "taxRate" ? ' aria-describedby="calculator-tax-help"' : ""}></label>`;
  return `<a class="calculator-skip" href="#calculator">${t.main}</a>
    <div class="calculator-shell"><header class="calculator-header"><a class="brand" href="/">${brandMark()}reentry</a><nav aria-label="${t.navigation}"><a href="/journal${language === "de" ? "?lang=de" : ""}">Journal</a><span class="calculator-language" role="group" aria-label="${t.language}"><a href="${path}" lang="en" hreflang="en"${language === "en" ? ' aria-current="page"' : ""}>English</a><a href="${path}?lang=de" lang="de" hreflang="de"${language === "de" ? ' aria-current="page"' : ""}>Deutsch</a></span></nav>${themePicker(undefined, language)}</header>
    <main id="calculator"><section class="calculator-intro"><h1>${heading}</h1><p>${t.intro}</p></section>
    <div class="calculator-grid"><section class="calculator-input-panel" aria-labelledby="calculator-input-heading"><div class="calculator-quick" aria-hidden="true"><span>${t.atOrBelow}</span><b data-quick-ceiling>—</b></div><h2 id="calculator-input-heading">${t.inputs}</h2><p class="calculator-note">${t.amountHelp}</p><form id="public-calculator" action="${path}" method="get" autocomplete="off"><fieldset disabled data-calculator-controls><legend class="calculator-sr-only">${t.inputs}</legend><label class="calculator-field" for="calc-currency"><span>${t.currency}</span><select id="calc-currency" data-field="currency">${["EUR", "USD", "GBP"].map((currency) => `<option value="${currency}"${currency === calculatorExample.currency ? " selected" : ""}>${currency}</option>`).join("")}</select></label><div class="calculator-fields">${calculatorFields.map(field).join("")}</div><p class="calculator-note" id="calculator-tax-help">${t.taxHelp}</p><label class="calculator-checkbox"><input id="calc-whole" data-field="whole" type="checkbox"><span>${t.whole}</span></label><p class="calculator-error" id="calculator-error" role="alert" hidden></p><div class="calculator-actions"><button type="submit">${t.submit}</button><button type="reset">${t.reset}</button></div></fieldset><noscript><p class="calculator-note">${t.javascript}</p></noscript><p class="calculator-note">${t.privacy}</p></form></section>
    <section class="calculator-output" aria-labelledby="calculator-result-heading"><div id="calculator-result" tabindex="-1" aria-live="polite" aria-atomic="true">${calculatorResultView(calculatorEstimate(calculatorExample), language)}</div><p class="calculator-note">${t.estimateHelp}</p></section></div>
    <section class="calculator-methodology" aria-labelledby="calculator-methodology-heading"><h2 id="calculator-methodology-heading">${t.methodology}</h2><h3>${t.example}</h3><p>${t.exampleText}</p><dl class="calculator-formulas">${t.formulas.map(([name, expression]) => `<div><dt>${name}</dt><dd>${expression}</dd></div>`).join("")}</dl><h3>${t.assumptionsTitle}</h3><ul>${t.assumptions.map((text) => `<li>${text}</li>`).join("")}</ul></section>
    <footer class="calculator-footer"><div><a href="/#/portfolio">${t.workspace}</a><p class="calculator-note">${t.workspaceHelp}</p></div><a href="/journal${language === "de" ? "?lang=de" : ""}">${t.journal}</a></footer>${legalLinks(language)}</main></div>`;
}

export function calculatorErrorView(error, language) {
  const t = calculatorCopy[language];
  return `${t.errorPrefix} ${t[error.field] || t.inputs}. ${t.errors[error.reason] || t.errors.number}`;
}
