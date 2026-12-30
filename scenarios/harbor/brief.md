# Harbor Rentals · synthetic customer brief

Compare equipment rental fees to reservations. Flag large overcharges and unknown reservations for review. Ignore discounts, even large ones. Ask operations for the threshold.

Use the first occurrence of each charge ID. Fees are USD with two decimals, quotes are integer cents. CSV fields are unquoted. Return the signed fee minus quote in cents, null for missing reservations. Use the harness reason codes unknown_shipment for missing reservations, variance for overcharges and within_tolerance otherwise.
