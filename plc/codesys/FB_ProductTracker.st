(* =====================================================================
   AutoLine 360 - FB_ProductTracker
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: packages/controller/src/tracker.ts  class ProductTracker

   Encoder-based FIFO of tracking slots (max GVL_Config.MAX_SLOTS):
     1. positions from encoder pulses since entry; run-time ages
     2. entry rising edge  -> new slot (FR-006)
     3. classify edge      -> earliest PENDING slot inside the window
                              (both bits = AMBIGUOUS -> REJECT, ALM-010)
        slot past window   -> UNKNOWN -> REJECT
     4. slot centre reaches diverter - lead:
          lane bin full    -> REJECT (rerouted)
          diverter ready   -> fire, slot moves to lane phase
          otherwise        -> REJECT (missed divert)
     5. accepted exit edges confirm exactly one slot (FR-009);
        no matching slot   -> untracked exit (ALM-014), never counted
     6. supervision: lane exit timeout / passed reject window (ALM-011),
        travel watchdog (ALM-005). Both latch until xPurge/xClearLatches.
   ===================================================================== *)

FUNCTION_BLOCK FB_ProductTracker
VAR_INPUT
    diEncoderPulses : DINT;
    xRunCommanded   : BOOL;    (* belt commanded in RUNNING (last scan) *)
    xEntryEdge      : BOOL;
    xClassifyEdge   : BOOL;
    xClassA         : BOOL;
    xClassB         : BOOL;
    xExitAAccepted  : BOOL;    (* from FB_Counter *)
    xExitBAccepted  : BOOL;
    xRejectAccepted : BOOL;
    xLaneAFull      : BOOL;
    xLaneBFull      : BOOL;
    rSpeedSetpoint  : REAL;
    xDivAReady      : BOOL;
    xDivBReady      : BOOL;
    xPurge          : BOOL;    (* reset after tracking-integrity fault *)
    xClearLatches   : BOOL;    (* reset after other faults *)
    xResetCounters  : BOOL;
END_VAR
VAR_OUTPUT
    xFireA            : BOOL;
    xFireB            : BOOL;
    xAmbiguousEvt     : BOOL;  (* -> ALM-010 *)
    xUntrackedExitEvt : BOOL;  (* -> ALM-014 *)
    xMissedExitEvt    : BOOL;  (* -> ALM-011 *)
    xTravelTimeoutEvt : BOOL;  (* -> ALM-005 *)
    udiAcceptedA      : UDINT;
    udiAcceptedB      : UDINT;
    udiRejected       : UDINT;
    udiEntered        : UDINT;
    udiRerouted       : UDINT;
    udiMissedDiverts  : UDINT;
    udiUntrackedExits : UDINT;
    udiPurged         : UDINT;
    usiCount          : USINT; (* slots in flight *)
END_VAR
VAR
    aSlot          : ARRAY[1..32] OF ST_TrackSlot;
    udiNextId      : UDINT := 1;
    xMissedLatched : BOOL;
    xTravelLatched : BOOL;
    i, k           : USINT;
    rCentre, rDivX : REAL;
    rPathM         : REAL;
    xFull, xReady  : BOOL;
    xFound         : BOOL;
END_VAR

xFireA := FALSE; xFireB := FALSE;
xAmbiguousEvt := FALSE; xUntrackedExitEvt := FALSE;
xMissedExitEvt := FALSE; xTravelTimeoutEvt := FALSE;

IF xResetCounters THEN
    udiAcceptedA := 0; udiAcceptedB := 0; udiRejected := 0; udiEntered := 0;
    udiRerouted := 0; udiMissedDiverts := 0; udiUntrackedExits := 0; udiPurged := 0;
END_IF;

IF xPurge THEN
    udiPurged := udiPurged + usiCount;
    usiCount := 0;
    xMissedLatched := FALSE;
    xTravelLatched := FALSE;
ELSIF xClearLatches THEN
    xMissedLatched := FALSE;
    xTravelLatched := FALSE;
END_IF;

(* 1. Positions and ages *)
FOR i := 1 TO usiCount DO
    IF aSlot[i].ePhase = E_SlotPhase.PH_MAIN THEN
        aSlot[i].rPositionM := GVL_Config.rPeEntryX
            + DINT_TO_REAL(diEncoderPulses - aSlot[i].diEntryPulses) / GVL_Config.rEncoderPulsesPerM;
    ELSE
        aSlot[i].tInLane := aSlot[i].tInLane + GVL_Config.tScanCycle;
    END_IF;
    IF xRunCommanded THEN
        aSlot[i].tAgeRun := aSlot[i].tAgeRun + GVL_Config.tScanCycle;
    END_IF;
END_FOR;

(* 2. Entry *)
IF xEntryEdge AND usiCount < GVL_Config.MAX_SLOTS THEN
    usiCount := usiCount + 1;
    rPathM := GVL_Config.rConveyorEnd - GVL_Config.rPeEntryX + GVL_Config.rLaneLength;
    aSlot[usiCount].udiSlotId := udiNextId;
    aSlot[usiCount].diEntryPulses := diEncoderPulses;
    aSlot[usiCount].rPositionM := GVL_Config.rPeEntryX;
    aSlot[usiCount].eClass := E_ProductClass.CLS_PENDING;
    aSlot[usiCount].eDestination := E_Destination.DEST_NONE;
    aSlot[usiCount].ePhase := E_SlotPhase.PH_MAIN;
    aSlot[usiCount].tInLane := T#0MS;
    aSlot[usiCount].tAgeRun := T#0MS;
    aSlot[usiCount].tMaxTravel := REAL_TO_TIME(rPathM / MAX(rSpeedSetpoint, 0.1) * 1000.0 * GVL_Config.rTravelWatchdogFactor)
                                  + GVL_Config.tTravelWatchdogMargin;
    udiNextId := udiNextId + 1;
    udiEntered := udiEntered + 1;
END_IF;
(* FIFO overflow is not expected at the configured feed rate; a real
   implementation must raise an alarm here. Listed in the compile checklist. *)

(* 3. Classification *)
IF xClassifyEdge THEN
    xFound := FALSE;
    FOR i := 1 TO usiCount DO
        IF NOT xFound AND aSlot[i].ePhase = E_SlotPhase.PH_MAIN AND aSlot[i].eClass = E_ProductClass.CLS_PENDING
           AND ABS(aSlot[i].rPositionM - GVL_Config.rClassifyX) <= GVL_Config.rClassifyWindowM THEN
            xFound := TRUE;
            IF xClassA AND xClassB THEN
                aSlot[i].eClass := E_ProductClass.CLS_AMBIGUOUS;
                aSlot[i].eDestination := E_Destination.DEST_REJECT;
                xAmbiguousEvt := TRUE;
            ELSIF xClassA THEN
                aSlot[i].eClass := E_ProductClass.CLS_A;
                aSlot[i].eDestination := E_Destination.DEST_A;
            ELSIF xClassB THEN
                aSlot[i].eClass := E_ProductClass.CLS_B;
                aSlot[i].eDestination := E_Destination.DEST_B;
            ELSE
                aSlot[i].eClass := E_ProductClass.CLS_UNKNOWN;
                aSlot[i].eDestination := E_Destination.DEST_REJECT;
            END_IF;
        END_IF;
    END_FOR;
    (* No slot in window: edge ignored (logged by the TS model). *)
END_IF;
FOR i := 1 TO usiCount DO
    IF aSlot[i].ePhase = E_SlotPhase.PH_MAIN AND aSlot[i].eClass = E_ProductClass.CLS_PENDING
       AND aSlot[i].rPositionM > GVL_Config.rClassifyX + GVL_Config.rClassifyWindowM THEN
        aSlot[i].eClass := E_ProductClass.CLS_UNKNOWN;
        aSlot[i].eDestination := E_Destination.DEST_REJECT;
    END_IF;
END_FOR;

(* 4. Diverter decisions *)
FOR i := 1 TO usiCount DO
    IF aSlot[i].ePhase = E_SlotPhase.PH_MAIN
       AND (aSlot[i].eDestination = E_Destination.DEST_A OR aSlot[i].eDestination = E_Destination.DEST_B) THEN
        IF aSlot[i].eDestination = E_Destination.DEST_A THEN
            rDivX := GVL_Config.rDiverterAX; xFull := xLaneAFull; xReady := xDivAReady AND NOT xFireA;
        ELSE
            rDivX := GVL_Config.rDiverterBX; xFull := xLaneBFull; xReady := xDivBReady AND NOT xFireB;
        END_IF;
        rCentre := aSlot[i].rPositionM - GVL_Config.rProductLength / 2.0;
        IF rCentre >= rDivX - GVL_Config.rDiverterLeadM THEN
            IF xFull THEN
                aSlot[i].eDestination := E_Destination.DEST_REJECT;
                udiRerouted := udiRerouted + 1;
            ELSIF xReady THEN
                IF aSlot[i].eDestination = E_Destination.DEST_A THEN
                    xFireA := TRUE; aSlot[i].ePhase := E_SlotPhase.PH_LANE_A;
                ELSE
                    xFireB := TRUE; aSlot[i].ePhase := E_SlotPhase.PH_LANE_B;
                END_IF;
                aSlot[i].tInLane := T#0MS;
            ELSE
                aSlot[i].eDestination := E_Destination.DEST_REJECT;
                udiMissedDiverts := udiMissedDiverts + 1;
            END_IF;
        END_IF;
    END_IF;
END_FOR;

(* 5. Exit confirmations: remove exactly one matching slot per accepted edge. *)
IF xExitAAccepted THEN
    k := 0;
    FOR i := 1 TO usiCount DO
        IF k = 0 AND aSlot[i].ePhase = E_SlotPhase.PH_LANE_A THEN k := i; END_IF;
    END_FOR;
    IF k > 0 THEN
        udiAcceptedA := udiAcceptedA + 1;
        FOR i := k TO usiCount - 1 DO aSlot[i] := aSlot[i + 1]; END_FOR;
        usiCount := usiCount - 1;
    ELSE
        udiUntrackedExits := udiUntrackedExits + 1; xUntrackedExitEvt := TRUE;
    END_IF;
END_IF;
IF xExitBAccepted THEN
    k := 0;
    FOR i := 1 TO usiCount DO
        IF k = 0 AND aSlot[i].ePhase = E_SlotPhase.PH_LANE_B THEN k := i; END_IF;
    END_FOR;
    IF k > 0 THEN
        udiAcceptedB := udiAcceptedB + 1;
        FOR i := k TO usiCount - 1 DO aSlot[i] := aSlot[i + 1]; END_FOR;
        usiCount := usiCount - 1;
    ELSE
        udiUntrackedExits := udiUntrackedExits + 1; xUntrackedExitEvt := TRUE;
    END_IF;
END_IF;
IF xRejectAccepted THEN
    k := 0;
    FOR i := 1 TO usiCount DO
        IF k = 0 AND aSlot[i].ePhase = E_SlotPhase.PH_MAIN AND aSlot[i].eDestination = E_Destination.DEST_REJECT
           AND ABS(aSlot[i].rPositionM - GVL_Config.rPeRejectX) <= GVL_Config.rRejectWindowM THEN k := i; END_IF;
    END_FOR;
    IF k > 0 THEN
        udiRejected := udiRejected + 1;
        FOR i := k TO usiCount - 1 DO aSlot[i] := aSlot[i + 1]; END_FOR;
        usiCount := usiCount - 1;
    ELSE
        udiUntrackedExits := udiUntrackedExits + 1; xUntrackedExitEvt := TRUE;
    END_IF;
END_IF;

(* 6. Supervision *)
FOR i := 1 TO usiCount DO
    IF NOT xMissedLatched THEN
        IF (aSlot[i].ePhase = E_SlotPhase.PH_LANE_A OR aSlot[i].ePhase = E_SlotPhase.PH_LANE_B)
           AND aSlot[i].tInLane > GVL_Config.tLaneExitTimeout THEN
            xMissedLatched := TRUE; xMissedExitEvt := TRUE;
        ELSIF aSlot[i].ePhase = E_SlotPhase.PH_MAIN
           AND aSlot[i].rPositionM > GVL_Config.rPeRejectX + GVL_Config.rRejectWindowM THEN
            xMissedLatched := TRUE; xMissedExitEvt := TRUE;
        END_IF;
    END_IF;
    IF NOT xTravelLatched AND aSlot[i].tAgeRun > aSlot[i].tMaxTravel THEN
        xTravelLatched := TRUE; xTravelTimeoutEvt := TRUE;
    END_IF;
END_FOR;
END_FUNCTION_BLOCK
