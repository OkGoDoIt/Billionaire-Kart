package com.okgodoit.billionairekart

import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class UnitsTest {
    @Test fun onlyAChoiceCounts() {
        assertNull(chosenUnits(Locale.US))
        assertNull(chosenUnits(Locale.forLanguageTag("de-DE-u-mu-celsius")))
        assertEquals("metric", chosenUnits(Locale.forLanguageTag("en-US-u-ms-metric-mu-celsius")))
        assertEquals("ussystem", chosenUnits(Locale.forLanguageTag("de-DE-u-ms-ussystem")))
        for (tag in listOf("en-US-x-u-ms-metric", "tr-TR-u-ms-invalid", "es-US-u-ms-metric-foo")) {
            assertNull(tag, chosenUnits(Locale.forLanguageTag(tag)))
        }
    }

    @Test fun appLanguageDoesNotHideSystemMeasurementAndRegion() {
        val system = Locale.forLanguageTag("es-US-u-ms-metric-rg-gbzzzz")
        val app = Locale.forLanguageTag("zh-Hant-TW")
        val hints = localeHints(listOf(app, system), listOf(system, Locale.FRANCE), app)
        assertEquals(listOf("zh-Hant-TW", "es-US", "fr-FR"), hints.languages)
        assertEquals("US", hints.region)
        assertEquals("GB", hints.regionOverride)
        assertEquals("metric", hints.units)
    }

    @Test fun secondChoiceLanguageAndTemperatureAreNotUnitChoices() {
        val first = Locale.forLanguageTag("es-US-u-mu-celsius")
        val prefs = listOf(first, Locale.forLanguageTag("fr-CA-u-ms-metric"))
        val hints = localeHints(prefs, prefs, first)
        assertEquals("US", hints.region)
        assertNull(hints.regionOverride)
        assertNull(hints.units)
        for (tag in listOf("en", "zh-Hant", "ar-001", "en-ZZ", "es-u-rg-zzzzzz", "es-x-u-rg-uszzzz")) {
            val loc = Locale.forLanguageTag(tag)
            val absent = localeHints(listOf(loc), listOf(loc), loc)
            assertNull(tag, absent.region)
            assertNull(tag, absent.regionOverride)
        }
    }
}
