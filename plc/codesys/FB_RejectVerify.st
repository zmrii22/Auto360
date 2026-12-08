(* =====================================================================
   AutoLine 360 - OLF-4 - FB_RejectVerify
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: VirtualController.runConfirmations() and the pendingReject /
            pendingOutfeed lists in controller.ts

   Every bottle leaving the register must be confirmed by a sensor:
     rejected -> reject chute sensor within 800 ms, else ALM-008 (ABORT)
     good     -> outfeed photoeye within 1500 ms, else ALM-009 (ABORT)
   An outfeed pulse with no good bottle expected also raises ALM-009.
   Good bottles are counted ONLY here, never at the filler.

   FIFOs are fixed rings of 16. Overflow raises the matching alarm
   (a real machine can never have 16 unconfirmed bottles).
   ===================================================================== *)
FUNCTION_BLOCK FB_RejectVerify
VAR_INPUT
    xRejectSensor  : BOOL;
    xOutfeedSensor : BOOL;
    xFreeze        : BOOL;                         (* aborted: stop the windows *)
    xClear         : BOOL;                         (* line clearance: drop all pending *)
    astEnqReject   : ARRAY[1..4] OF ST_Pending;    (* xUsed = enqueue this scan *)
    astEnqOutfeed  : ARRAY[1..4] OF ST_Pending;
END_VAR
VAR_OUTPUT
    xRejectCounted  : BOOL;                        (* pulse *)
    eRejectReason   : E_RejectReason;
    xGoodCounted    : BOOL;                        (* pulse *)
    xRejectTimeout  : BOOL;                        (* pulse: ALM-008 *)
    xOutfeedFault   : BOOL;                        (* pulse: ALM-009 *)
    uiPendingReject : UINT;
    uiPendingOutfeed : UINT;
END_VAR
VAR
    astRej       : ARRAY[0..15] OF ST_Pending;
    astOut       : ARRAY[0..15] OF ST_Pending;
    uiRejHead    : UINT;
    uiOutHead    : UINT;
    i            : INT;
    idx          : UINT;
    rtReject     : R_TRIG;
    rtOutfeed    : R_TRIG;
    stEmpty      : ST_Pending;
END_VAR

xRejectCounted := FALSE;
xGoodCounted := FALSE;
xRejectTimeout := FALSE;
xOutfeedFault := FALSE;

IF xClear THEN
    FOR i := 0 TO 15 DO astRej[i] := stEmpty; astOut[i] := stEmpty; END_FOR;
    uiPendingReject := 0; uiPendingOutfeed := 0;
END_IF;

(* enqueue *)
FOR i := 1 TO 4 DO
    IF astEnqReject[i].xUsed THEN
        IF uiPendingReject >= 16 THEN
            xRejectTimeout := TRUE;
        ELSE
            idx := (uiRejHead + uiPendingReject) MOD 16;
            astRej[idx] := astEnqReject[i];
            astRej[idx].diLeftMs := GVL_Config.diRejectConfirmMs;
            uiPendingReject := uiPendingReject + 1;
        END_IF;
    END_IF;
    IF astEnqOutfeed[i].xUsed THEN
        IF uiPendingOutfeed >= 16 THEN
            xOutfeedFault := TRUE;
        ELSE
            idx := (uiOutHead + uiPendingOutfeed) MOD 16;
            astOut[idx] := astEnqOutfeed[i];
            astOut[idx].diLeftMs := GVL_Config.diOutfeedConfirmMs;
            uiPendingOutfeed := uiPendingOutfeed + 1;
        END_IF;
    END_IF;
END_FOR;

(* sensor edges: each pulse confirms the oldest pending bottle *)
rtReject(CLK := xRejectSensor);
IF rtReject.Q AND uiPendingReject > 0 THEN
    eRejectReason := astRej[uiRejHead].eReason;
    xRejectCounted := TRUE;
    astRej[uiRejHead] := stEmpty;
    uiRejHead := (uiRejHead + 1) MOD 16;
    uiPendingReject := uiPendingReject - 1;
END_IF;

rtOutfeed(CLK := xOutfeedSensor);
IF rtOutfeed.Q THEN
    IF uiPendingOutfeed > 0 THEN
        xGoodCounted := TRUE;
        astOut[uiOutHead] := stEmpty;
        uiOutHead := (uiOutHead + 1) MOD 16;
        uiPendingOutfeed := uiPendingOutfeed - 1;
    ELSE
        xOutfeedFault := TRUE;
    END_IF;
END_IF;

(* confirm windows: only the oldest of each list is supervised *)
IF xFreeze THEN
    IF uiPendingReject > 0 THEN astRej[uiRejHead].xFrozen := TRUE; END_IF;
    IF uiPendingOutfeed > 0 THEN astOut[uiOutHead].xFrozen := TRUE; END_IF;
ELSE
    IF uiPendingReject > 0 AND NOT astRej[uiRejHead].xFrozen THEN
        astRej[uiRejHead].diLeftMs := astRej[uiRejHead].diLeftMs - GVL_Config.diScanMs;
        IF astRej[uiRejHead].diLeftMs < 0 THEN
            astRej[uiRejHead].xFrozen := TRUE;      (* report once *)
            xRejectTimeout := TRUE;
        END_IF;
    END_IF;
    IF uiPendingOutfeed > 0 AND NOT astOut[uiOutHead].xFrozen THEN
        astOut[uiOutHead].diLeftMs := astOut[uiOutHead].diLeftMs - GVL_Config.diScanMs;
        IF astOut[uiOutHead].diLeftMs < 0 THEN
            astOut[uiOutHead].xFrozen := TRUE;
            xOutfeedFault := TRUE;
        END_IF;
    END_IF;
END_IF;
END_FUNCTION_BLOCK
