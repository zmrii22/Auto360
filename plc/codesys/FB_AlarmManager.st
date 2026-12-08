(* =====================================================================
   AutoLine 360 - FB_AlarmManager
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: packages/controller/src/alarm-manager.ts

   ISA-18.2 style lifecycle per alarm code:
     level alarms   : axCondition[i] TRUE -> present+active+unacked;
                      condition FALSE     -> active cleared (stays listed).
     detection events: axEvent[i] pulse   -> present, inactive, unacked
                      (jam, diverter timeout, missed exit, precheck...).
   Non-latching alarms leave the list once inactive AND acknowledged.
   Latching alarms leave the list only on xReset, and only if inactive AND
   acknowledged; xResetAllowed tells the sequence whether RESET may proceed.
   ===================================================================== *)

FUNCTION_BLOCK FB_AlarmManager
VAR_INPUT
    axCondition    : ARRAY[1..14] OF BOOL;   (* level conditions, this scan *)
    axEvent        : ARRAY[1..14] OF BOOL;   (* one-scan detection pulses *)
    xAcknowledgeAll: BOOL;                   (* one-scan *)
    xReset         : BOOL;                   (* one-scan; only acted on when xResetAllowed *)
    udiNowMs       : UDINT;
END_VAR
VAR_OUTPUT
    axPresent         : ARRAY[1..14] OF BOOL;
    axUnacked         : ARRAY[1..14] OF BOOL;
    xTripping         : BOOL;   (* any machine-tripping alarm listed *)
    xResetAllowed     : BOOL;   (* no latching alarm still active or unacked *)
    xHighPresent      : BOOL;   (* CRITICAL/HIGH listed -> red lamp *)
    xUnackedMediumUp  : BOOL;   (* unacked MEDIUM or worse -> buzzer *)
    xPurgeTracking    : BOOL;   (* one-scan: reset removed a tracking-integrity alarm *)
    eFirstTrip        : E_AlarmCode;
END_VAR
VAR
    aInst : ARRAY[1..14] OF ST_AlarmInstance;
    aDef  : ARRAY[1..14] OF ST_AlarmDef := [
        (eSeverity := E_AlarmSeverity.SEV_CRITICAL, xTripsMachine := TRUE,  xLatching := TRUE,  xInvalidatesTracking := FALSE), (* 001 *)
        (eSeverity := E_AlarmSeverity.SEV_CRITICAL, xTripsMachine := TRUE,  xLatching := TRUE,  xInvalidatesTracking := FALSE), (* 002 *)
        (eSeverity := E_AlarmSeverity.SEV_CRITICAL, xTripsMachine := TRUE,  xLatching := TRUE,  xInvalidatesTracking := FALSE), (* 003 *)
        (eSeverity := E_AlarmSeverity.SEV_HIGH,     xTripsMachine := TRUE,  xLatching := TRUE,  xInvalidatesTracking := FALSE), (* 004 *)
        (eSeverity := E_AlarmSeverity.SEV_HIGH,     xTripsMachine := TRUE,  xLatching := TRUE,  xInvalidatesTracking := TRUE),  (* 005 *)
        (eSeverity := E_AlarmSeverity.SEV_HIGH,     xTripsMachine := TRUE,  xLatching := TRUE,  xInvalidatesTracking := TRUE),  (* 006 *)
        (eSeverity := E_AlarmSeverity.SEV_HIGH,     xTripsMachine := TRUE,  xLatching := TRUE,  xInvalidatesTracking := TRUE),  (* 007 *)
        (eSeverity := E_AlarmSeverity.SEV_MEDIUM,   xTripsMachine := FALSE, xLatching := FALSE, xInvalidatesTracking := FALSE), (* 008 *)
        (eSeverity := E_AlarmSeverity.SEV_CRITICAL, xTripsMachine := TRUE,  xLatching := TRUE,  xInvalidatesTracking := FALSE), (* 009 *)
        (eSeverity := E_AlarmSeverity.SEV_WARNING,  xTripsMachine := FALSE, xLatching := FALSE, xInvalidatesTracking := FALSE), (* 010 *)
        (eSeverity := E_AlarmSeverity.SEV_HIGH,     xTripsMachine := TRUE,  xLatching := TRUE,  xInvalidatesTracking := TRUE),  (* 011 *)
        (eSeverity := E_AlarmSeverity.SEV_WARNING,  xTripsMachine := FALSE, xLatching := FALSE, xInvalidatesTracking := FALSE), (* 012 *)
        (eSeverity := E_AlarmSeverity.SEV_HIGH,     xTripsMachine := TRUE,  xLatching := TRUE,  xInvalidatesTracking := FALSE), (* 013 *)
        (eSeverity := E_AlarmSeverity.SEV_WARNING,  xTripsMachine := FALSE, xLatching := FALSE, xInvalidatesTracking := FALSE)  (* 014 *)
    ];
    i : USINT;
END_VAR

xPurgeTracking := FALSE;

(* 1. Level conditions and detection events. *)
FOR i := 1 TO 14 DO
    IF axCondition[i] THEN
        IF NOT aInst[i].xPresent OR NOT aInst[i].xActive THEN
            aInst[i].xPresent := TRUE;
            aInst[i].xActive := TRUE;
            aInst[i].xAcknowledged := FALSE;
            aInst[i].udiRaisedMs := udiNowMs;
            aInst[i].uiOccurrences := aInst[i].uiOccurrences + 1;
        END_IF;
    ELSIF aInst[i].xActive THEN
        aInst[i].xActive := FALSE;   (* return to normal; stays listed until ack (and reset if latching) *)
    END_IF;

    IF axEvent[i] THEN
        aInst[i].xPresent := TRUE;
        aInst[i].xAcknowledged := FALSE;
        aInst[i].udiRaisedMs := udiNowMs;
        aInst[i].uiOccurrences := aInst[i].uiOccurrences + 1;
    END_IF;
END_FOR;

(* 2. Acknowledge (does NOT reset). *)
IF xAcknowledgeAll THEN
    FOR i := 1 TO 14 DO
        IF aInst[i].xPresent THEN
            aInst[i].xAcknowledged := TRUE;
        END_IF;
    END_FOR;
END_IF;

(* 3. Non-latching alarms leave once inactive and acknowledged. *)
FOR i := 1 TO 14 DO
    IF aInst[i].xPresent AND NOT aDef[i].xLatching AND NOT aInst[i].xActive AND aInst[i].xAcknowledged THEN
        aInst[i].xPresent := FALSE;
    END_IF;
END_FOR;

(* 4. Reset permission: every latching alarm must be inactive and acknowledged. *)
xResetAllowed := TRUE;
FOR i := 1 TO 14 DO
    IF aInst[i].xPresent AND aDef[i].xLatching AND (aInst[i].xActive OR NOT aInst[i].xAcknowledged) THEN
        xResetAllowed := FALSE;
    END_IF;
END_FOR;

(* 5. Reset removes cleared + acknowledged latching alarms. *)
IF xReset AND xResetAllowed THEN
    FOR i := 1 TO 14 DO
        IF aInst[i].xPresent AND aDef[i].xLatching THEN
            IF aDef[i].xInvalidatesTracking THEN
                xPurgeTracking := TRUE;
            END_IF;
            aInst[i].xPresent := FALSE;
        END_IF;
    END_FOR;
END_IF;

(* 6. Summary outputs. *)
xTripping := FALSE;
xHighPresent := FALSE;
xUnackedMediumUp := FALSE;
eFirstTrip := E_AlarmCode.ALM_NONE;
FOR i := 1 TO 14 DO
    axPresent[i] := aInst[i].xPresent;
    axUnacked[i] := aInst[i].xPresent AND NOT aInst[i].xAcknowledged;
    IF aInst[i].xPresent THEN
        IF aDef[i].xTripsMachine THEN
            xTripping := TRUE;
            IF eFirstTrip = E_AlarmCode.ALM_NONE THEN
                eFirstTrip := TO_USINT(i);
            END_IF;
        END_IF;
        IF aDef[i].eSeverity <= E_AlarmSeverity.SEV_HIGH THEN
            xHighPresent := TRUE;
        END_IF;
        IF axUnacked[i] AND aDef[i].eSeverity <= E_AlarmSeverity.SEV_MEDIUM THEN
            xUnackedMediumUp := TRUE;
        END_IF;
    END_IF;
END_FOR;
END_FUNCTION_BLOCK
