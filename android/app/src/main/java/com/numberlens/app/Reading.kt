package com.numberlens.app

import com.google.firebase.ai.annotations.Generable
import com.google.firebase.ai.annotations.Guide
import kotlinx.serialization.Serializable

/**
 * What the model is asked to return when it reads a photo or a sentence.
 *
 * This is the same shape, with the same field meanings, as the schema the web
 * app gives the model (src/ai/models.ts). The Firebase AI schema is generated
 * from this class, so the output is constrained on-device and in the cloud
 * alike. Every field except `kind` may be left out when it does not apply.
 *
 * The values are copied, never trusted: the shared TypeScript re-parses and
 * range-checks every one of them (src/engine/interpret.ts) before use.
 */
@Serializable
@Generable(description = "The numbers copied from a price tag, receipt, timetable or bill. Nothing is calculated.")
data class Reading(
    @Guide(description = "Which ONE situation this is: discount, compare, total, time, bill or none.")
    val kind: String,
    @Guide(description = "ISO currency code seen (USD, GBP, EUR, INR, JPY, CAD, AUD, CHF...). Leave out if no currency is shown.")
    val currency: String? = null,
    @Guide(description = "Short name of the thing: the product, the bus, or who the bill is from.")
    val label: String? = null,
    @Guide(description = "discount only: the ORIGINAL price before the discount, digits as written.")
    val price: String? = null,
    @Guide(description = "discount only: the percent taken off, as a number. '30% off' is 30.")
    val percentOff: Double? = null,
    @Guide(description = "discount only: the NEW lower price when a label prints an old and a new price.")
    val salePrice: String? = null,
    @Guide(description = "compare: exactly two options. total: one entry per line bought, with tax or tip lines too, but not subtotal, total, cash, card or change lines.")
    val items: List<ReadItem>? = null,
    @Guide(description = "total only: the FINAL total printed on a receipt, after tax.")
    val printedTotal: String? = null,
    @Guide(description = "total only: the money the person SAYS they have. Never copy a total here.")
    val moneyInHand: String? = null,
    @Guide(description = "time only: the clock time something happens, as written.")
    val targetTime: String? = null,
    @Guide(description = "time only: the current clock time, only if it is shown or stated.")
    val nowTime: String? = null,
    @Guide(description = "bill only: the amount to pay, digits as written.")
    val amountDue: String? = null,
    @Guide(description = "bill only: the date payment is due, as YYYY-MM-DD if the year is shown, otherwise as written.")
    val dueDate: String? = null,
    @Guide(description = "bill only: the minimum payment allowed, if printed.")
    val minimumDue: String? = null,
) { companion object }

@Serializable
@Generable(description = "One option being compared, or one line of a receipt.")
data class ReadItem(
    @Guide(description = "Name of this option or line.")
    val label: String,
    @Guide(description = "The price of this option, or this line's own total (not the price of one), digits as written.")
    val amount: String,
    @Guide(description = "compare only: how much you get for that price. '500 g' is 500. '3 for 5' is 3.")
    val quantity: Double? = null,
    @Guide(description = "compare only: the unit of the quantity: g, kg, oz, lb, ml, l, fl oz, or item.")
    val unit: String? = null,
) { companion object }
