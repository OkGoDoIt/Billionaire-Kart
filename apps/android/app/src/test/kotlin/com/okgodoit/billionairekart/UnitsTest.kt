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
    }
}
