# Northline Freight · synthetic customer brief

Every morning we compare carrier invoices against booked shipment costs. Please flag large differences in either direction and any unknown shipment. We need a reason for each exception. Count each invoice once even if the export repeats a row.

Our shipment system exports integer cents. The carrier sends USD with two decimal places. Invoice IDs are unique except for identical repeats. Ignore row order. Both files use simple unquoted CSV.

Return one row per invoice with invoice_id, status, reason and signed delta_cents (billed minus booked). Leave the delta blank for unknown shipments. Include a summary of unique invoices, review count and total billed cents across all unique invoices.

Ask the operations lead what counts as a large difference before implementation.
