(* =====================================================================
   AutoLine 360 - OLF-4 oral liquid filling & capping line - PRG_Main
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: VirtualController.scan() in packages/controller/src/controller.ts

   Call from a cyclic task every 20 ms (GVL_Config.tScanCycle).
   Fixed scan order (docs/03-SEQUENCE.md):
     0. input copy (per-head arrays)
     1. HMI commands and pushbuttons (START/RESET need an HMI session; STOP always works)
     2. alarm conditions                         (FB_AlarmManager)
     3. alarm reactions + 4. PackML state         (FB_PackMLState)
     5. machine cycle WAIT -> INDEX -> SETTLE -> WORK and stations
     6. reject / outfeed confirmation             (FB_RejectVerify)
     7. jog (MAINTENANCE)
     8. output image, tank inlet, stack light
     9. status to GVL_HMI
   Educational logic for a SIMULATED machine. Not a safety program.
   ===================================================================== *)
PROGRAM PRG_Main
VAR
    fbAlarm    : FB_AlarmManager;
    fbState    : FB_PackMLState;
    fbIndex    : FB_IndexServo;
    fbFill     : FB_FillStation;
    fbCap      : FB_CapStation;
    fbWeigh    : FB_CheckWeigher;
    fbReg      : FB_ShiftRegister;
    fbVerify   : FB_RejectVerify;
    rtStartPB  : R_TRIG;
    rtStopPB   : R_TRIG;
    rtResetPB  : R_TRIG;

    udiNowMs   : UDINT;
    eStep      : E_CycleStep := E_CycleStep.WAIT;
    tStep      : TIME;
    udiLastIndexMs : UDINT;
    xIndexedOnce   : BOOL;
    xInfeedThisIndex : BOOL;
    xWorkStart : BOOL;
    xSettled   : BOOL;

    (* per-head input copies *)
    axPresent  : ARRAY[1..4] OF BOOL;
    axPumpBusy : ARRAY[1..4] OF BOOL;
    axVisOk    : ARRAY[1..4] OF BOOL;
    arTareIn   : ARRAY[1..4] OF REAL;
    arGross    : ARRAY[1..4] OF REAL;
    arTorque   : ARRAY[1..4] OF REAL;

    (* per-head output images *)
    axRejectPush : ARRAY[1..4] OF BOOL;

    (* alarms *)
    axCond     : ARRAY[1..22] OF BOOL;
    axEvent    : ARRAY[1..22] OF BOOL;
    xAlmReset  : BOOL;
    eAlmResetAction : E_AlarmAction;
    xAbortLatched : BOOL;     (* abort event raised after the state block ran *)
    xHoldLatched  : BOOL;

    (* commands *)
    xStartReq, xStopReq, xHoldReq, xUnholdReq, xResetReq, xClearReq : BOOL;
    sStartBlock : STRING(80);
    xBasicOk   : BOOL;
    xAborted   : BOOL;
    xProducing : BOOL;
    xCycleState : BOOL;
    xInfeedWanted : BOOL;
    xSuspend   : BOOL;
    xHomed     : BOOL;
    uiPendingGood : UINT;

    (* reject station *)
    eRejPhase  : E_StationPhase := E_StationPhase.IDLE;
    tRej       : TIME;
    axRejHeads : ARRAY[1..4] OF BOOL;
    astEnqRej  : ARRAY[1..4] OF ST_Pending;
    astEnqOut  : ARRAY[1..4] OF ST_Pending;

    (* fill *)
    axFillSel  : ARRAY[1..4] OF BOOL;
    arVol      : ARRAY[1..4] OF REAL;

    (* jog *)
    eJog       : E_JogKind := E_JogKind.NONE;
    usiJogHead : USINT;
    xJogBack   : BOOL;
    tJog       : TIME;

    xTankInlet : BOOL;
    xAnyCap    : BOOL;
    g, h       : INT;
    stEmpty    : ST_Pending;
    stEmptyRec : ST_BottleRecord;
    astTareOut : ARRAY[1..4] OF ST_BottleRecord;
    axHoldNozzle : ARRAY[1..4] OF BOOL;      (* nozzles flagged by ALM-010 / ALM-011 *)
END_VAR

udiNowMs := udiNowMs + TIME_TO_UDINT(GVL_Config.tScanCycle);
GVL_HMI.iCmdResult := 0;

(* ================================================== 0. input copy *)
axPresent[1] := GVL_IO.DI_BottlePresent_1; axPresent[2] := GVL_IO.DI_BottlePresent_2;
axPresent[3] := GVL_IO.DI_BottlePresent_3; axPresent[4] := GVL_IO.DI_BottlePresent_4;
axPumpBusy[1] := GVL_IO.DI_PumpBusy_1; axPumpBusy[2] := GVL_IO.DI_PumpBusy_2;
axPumpBusy[3] := GVL_IO.DI_PumpBusy_3; axPumpBusy[4] := GVL_IO.DI_PumpBusy_4;
axVisOk[1] := GVL_IO.DI_VisCapOK_1; axVisOk[2] := GVL_IO.DI_VisCapOK_2;
axVisOk[3] := GVL_IO.DI_VisCapOK_3; axVisOk[4] := GVL_IO.DI_VisCapOK_4;
arTareIn[1] := GVL_IO.AI_TareIn_1; arTareIn[2] := GVL_IO.AI_TareIn_2;
arTareIn[3] := GVL_IO.AI_TareIn_3; arTareIn[4] := GVL_IO.AI_TareIn_4;
arGross[1] := GVL_IO.AI_Gross_1; arGross[2] := GVL_IO.AI_Gross_2;
arGross[3] := GVL_IO.AI_Gross_3; arGross[4] := GVL_IO.AI_Gross_4;
arTorque[1] := GVL_IO.AI_CapTorque_1; arTorque[2] := GVL_IO.AI_CapTorque_2;
arTorque[3] := GVL_IO.AI_CapTorque_3; arTorque[4] := GVL_IO.AI_CapTorque_4;

xBasicOk := GVL_IO.DI_EStopHealthy AND GVL_IO.DI_DoorsClosed AND GVL_IO.DI_AirHealthy
            AND GVL_IO.DI_IndexServoReady AND GVL_IO.DI_PumpReady AND GVL_IO.DI_VisionReady;
xHomed := GVL_IO.DI_IndexInPosition AND GVL_IO.DI_NozzleBeamUp AND GVL_IO.DI_CapperUp AND GVL_IO.DI_RejectPushersHome;

(* bottles still expected downstream *)
uiPendingGood := fbVerify.uiPendingOutfeed;
FOR g := 0 TO 6 DO
    FOR h := 1 TO 4 DO
        IF GVL_Line.astReg[g, h].xOccupied AND GVL_Line.astReg[g, h].eReject = E_RejectReason.NONE THEN
            uiPendingGood := uiPendingGood + 1;
        END_IF;
    END_FOR;
END_FOR;
xInfeedWanted := GVL_HMI.udiBatchTarget = 0 OR (GVL_HMI.stCounters.udiGood + uiPendingGood) < GVL_HMI.udiBatchTarget;
xSuspend := GVL_IO.DI_TankLowLow OR NOT GVL_IO.DI_CapChuteOK OR GVL_IO.DI_OutfeedFull
            OR (xInfeedWanted AND NOT GVL_IO.DI_InfeedBottlesOK);

(* ================================================== 1. commands *)
xStartReq := FALSE; xStopReq := FALSE; xHoldReq := FALSE; xUnholdReq := FALSE; xResetReq := FALSE; xClearReq := FALSE;
xAlmReset := FALSE; eAlmResetAction := E_AlarmAction.NONE;

(* start blocker, also published as xStartReady *)
IF fbState.eState <> E_PackMLState.IDLE THEN sStartBlock := 'START needs IDLE';
ELSIF GVL_HMI.eMode <> E_MachineMode.PRODUCTION THEN sStartBlock := 'MAINTENANCE mode';
ELSIF NOT GVL_HMI.xSessionActive THEN sStartBlock := 'no operator logged in';
ELSIF NOT GVL_HMI.xBatchLoaded THEN sStartBlock := 'no batch loaded';
ELSIF GVL_HMI.xLineClearancePending THEN sStartBlock := 'line clearance not confirmed';
ELSIF GVL_HMI.udiBatchTarget > 0 AND GVL_HMI.stCounters.udiGood >= GVL_HMI.udiBatchTarget THEN sStartBlock := 'batch target already reached';
ELSIF NOT xBasicOk THEN sStartBlock := 'permissive missing';
ELSIF fbAlarm.xAbortPresent THEN sStartBlock := 'abort alarm present';
ELSIF fbAlarm.xHoldBlocker THEN sStartBlock := 'hold alarm present';
ELSIF GVL_IO.DI_TankLowLow THEN sStartBlock := 'product tank low-low';
ELSE sStartBlock := '';
END_IF;

rtStartPB(CLK := GVL_IO.DI_StartPB);
rtStopPB(CLK := GVL_IO.DI_StopPB);
rtResetPB(CLK := GVL_IO.DI_ResetPB);

IF GVL_HMI.xCmdStop OR rtStopPB.Q THEN
    xStopReq := TRUE;                                    (* STOP never needs a session *)
END_IF;
IF GVL_HMI.xCmdStart OR rtStartPB.Q THEN
    IF sStartBlock = '' THEN xStartReq := TRUE; ELSE GVL_HMI.iCmdResult := -1; GVL_HMI.sCmdReason := sStartBlock; END_IF;
END_IF;
IF GVL_HMI.xCmdHold THEN xHoldReq := TRUE; END_IF;
IF GVL_HMI.xCmdUnhold THEN
    IF fbAlarm.xHoldBlocker THEN GVL_HMI.iCmdResult := -1; GVL_HMI.sCmdReason := 'hold alarm active or not acknowledged';
    ELSIF NOT xBasicOk THEN GVL_HMI.iCmdResult := -1; GVL_HMI.sCmdReason := 'permissive missing';
    ELSIF fbState.eState = E_PackMLState.HELD THEN
        xUnholdReq := TRUE; xAlmReset := TRUE; eAlmResetAction := E_AlarmAction.HOLD;
        (* nozzles flagged for inspection restart from a clean correction *)
        FOR h := 1 TO 4 DO
            IF axHoldNozzle[h] THEN
                GVL_HMI.astNozzle[h].uiConsecutiveRejects := 0;
                IF ABS(GVL_HMI.astNozzle[h].rCorrection - 1.0) >= GVL_Config.rWcLimit - 0.000001 THEN
                    GVL_HMI.astNozzle[h].rCorrection := 1.0;
                    GVL_HMI.astNozzle[h].udiGeneration := GVL_HMI.astNozzle[h].udiGeneration + 1;
                    GVL_HMI.astNozzle[h].usiBufN := 0;
                END_IF;
                axHoldNozzle[h] := FALSE;
            END_IF;
        END_FOR;
    END_IF;
END_IF;
IF GVL_HMI.xCmdReset OR (rtResetPB.Q AND GVL_HMI.xSessionActive AND fbState.eState <> E_PackMLState.ABORTED) THEN
    IF GVL_HMI.xLineClearancePending THEN GVL_HMI.iCmdResult := -1; GVL_HMI.sCmdReason := 'line clearance not confirmed';
    ELSIF fbAlarm.xAnyBlocker THEN GVL_HMI.iCmdResult := -1; GVL_HMI.sCmdReason := 'latched alarm active or not acknowledged';
    ELSE xResetReq := TRUE; xAlmReset := TRUE; eAlmResetAction := E_AlarmAction.NONE;
    END_IF;
END_IF;
IF GVL_HMI.xCmdClear OR (rtResetPB.Q AND GVL_HMI.xSessionActive AND fbState.eState = E_PackMLState.ABORTED) THEN
    IF fbAlarm.xAbortBlocker THEN GVL_HMI.iCmdResult := -1; GVL_HMI.sCmdReason := 'abort alarm active or not acknowledged';
    ELSE xClearReq := TRUE; xAlmReset := TRUE; eAlmResetAction := E_AlarmAction.ABORT;
    END_IF;
END_IF;

(* mode change: STOPPED or IDLE only *)
IF GVL_HMI.xCmdSetMode THEN
    IF fbState.eState = E_PackMLState.STOPPED OR fbState.eState = E_PackMLState.IDLE THEN
        GVL_HMI.eMode := GVL_HMI.eModeReq; eJog := E_JogKind.NONE; GVL_HMI.iCmdResult := 1;
    ELSE GVL_HMI.iCmdResult := -1; GVL_HMI.sCmdReason := 'mode change needs STOPPED or IDLE';
    END_IF;
END_IF;

(* setpoints: validated range; out of range or wrong state -> refused + ALM-020 *)
IF GVL_HMI.xCmdApplySetpoints THEN
    IF GVL_HMI.uiCycleRateReq < GVL_Config.uiCycleRateMin OR GVL_HMI.uiCycleRateReq > GVL_Config.uiCycleRateMax
       OR GVL_HMI.rFillTrimReq < GVL_Config.rFillTrimMin OR GVL_HMI.rFillTrimReq > GVL_Config.rFillTrimMax
       OR GVL_HMI.udiBatchTargetReq > GVL_Config.udiBatchTargetMax THEN
        axEvent[20] := TRUE; GVL_HMI.iCmdResult := -1; GVL_HMI.sCmdReason := 'setpoint out of range';
    ELSIF (GVL_HMI.xWeightControlReq <> GVL_Setpoints.xWeightControl OR GVL_HMI.udiBatchTargetReq <> GVL_HMI.udiBatchTarget)
       AND NOT (fbState.eState = E_PackMLState.STOPPED OR fbState.eState = E_PackMLState.IDLE OR fbState.eState = E_PackMLState.COMPLETE) THEN
        axEvent[20] := TRUE; GVL_HMI.iCmdResult := -1; GVL_HMI.sCmdReason := 'weight control and target only while stopped';
    ELSE
        GVL_Setpoints.uiCycleRateLimit := GVL_HMI.uiCycleRateReq;
        GVL_Setpoints.rFillTrimPct := GVL_HMI.rFillTrimReq;
        IF GVL_HMI.xWeightControlReq <> GVL_Setpoints.xWeightControl THEN
            FOR h := 1 TO 4 DO GVL_HMI.astNozzle[h].usiBufN := 0; END_FOR;
        END_IF;
        GVL_Setpoints.xWeightControl := GVL_HMI.xWeightControlReq;
        GVL_HMI.udiBatchTarget := GVL_HMI.udiBatchTargetReq;
        GVL_HMI.iCmdResult := 1;
    END_IF;
END_IF;

(* batch load from the SCADA/MES layer (it has already checked state and emptiness) *)
IF GVL_HMI.xCmdLoadBatch THEN
    GVL_HMI.sBatchNo := GVL_HMI.sBatchNoReq;
    GVL_HMI.stRecipe := GVL_HMI.stRecipeReq;
    GVL_HMI.udiBatchTarget := GVL_HMI.udiTargetReq;
    GVL_HMI.xBatchLoaded := TRUE;
    MEMSET(ADR(GVL_HMI.stCounters), 0, SIZEOF(GVL_HMI.stCounters));
    FOR h := 1 TO 4 DO
        MEMSET(ADR(GVL_HMI.astNozzle[h]), 0, SIZEOF(GVL_HMI.astNozzle[h]));
        GVL_HMI.astNozzle[h].rCorrection := 1.0;
    END_FOR;
END_IF;
IF GVL_HMI.xCmdUnloadBatch THEN GVL_HMI.xBatchLoaded := FALSE; END_IF;

(* line clearance: every presence sensor and load cell must read empty *)
IF GVL_HMI.xCmdConfirmClearance THEN
    IF NOT GVL_HMI.xLineClearancePending THEN GVL_HMI.iCmdResult := -1; GVL_HMI.sCmdReason := 'no line clearance pending';
    ELSIF NOT (fbState.eState = E_PackMLState.STOPPED OR fbState.eState = E_PackMLState.ABORTED) THEN
        GVL_HMI.iCmdResult := -1; GVL_HMI.sCmdReason := 'needs STOPPED or ABORTED';
    ELSIF axPresent[1] OR axPresent[2] OR axPresent[3] OR axPresent[4] THEN
        GVL_HMI.iCmdResult := -1; GVL_HMI.sCmdReason := 'bottle still detected at infeed';
    ELSIF MAX(MAX(arTareIn[1], arTareIn[2]), MAX(arTareIn[3], arTareIn[4])) > GVL_Config.rEmptyCellMaxG
       OR MAX(MAX(arGross[1], arGross[2]), MAX(arGross[3], arGross[4])) > GVL_Config.rEmptyCellMaxG THEN
        GVL_HMI.iCmdResult := -1; GVL_HMI.sCmdReason := 'a load cell is still loaded';
    ELSE
        GVL_HMI.stCounters.udiCleared := GVL_HMI.stCounters.udiCleared + fbReg.uiCount + fbVerify.uiPendingReject + fbVerify.uiPendingOutfeed;
        fbReg(xShift := FALSE, xClear := TRUE, axPresent := axPresent, astReg := GVL_Line.astReg, udiNextId := GVL_Line.udiNextBottleId);
        fbVerify(xClear := TRUE);
        fbVerify.xClear := FALSE;
        GVL_HMI.xLineClearancePending := FALSE;
        eStep := E_CycleStep.WAIT;
        GVL_HMI.iCmdResult := 1;
    END_IF;
END_IF;

(* jog requests: MAINTENANCE, STOPPED or IDLE, permissives, no abort alarm *)
IF GVL_HMI.eJogReq <> E_JogKind.NONE THEN
    IF GVL_HMI.eMode <> E_MachineMode.MAINTENANCE OR NOT (fbState.eState = E_PackMLState.STOPPED OR fbState.eState = E_PackMLState.IDLE)
       OR eJog <> E_JogKind.NONE OR NOT xBasicOk OR fbAlarm.xAbortPresent
       OR (GVL_HMI.eJogReq = E_JogKind.INDEX AND (fbReg.uiCount + fbVerify.uiPendingReject + fbVerify.uiPendingOutfeed) > 0) THEN
        GVL_HMI.iCmdResult := -1; GVL_HMI.sCmdReason := 'jog not permitted';
    ELSE
        eJog := GVL_HMI.eJogReq; usiJogHead := GVL_HMI.usiJogHead; xJogBack := FALSE; tJog := T#0MS;
        GVL_HMI.iCmdResult := 1;
    END_IF;
END_IF;

(* ================================================== 2. alarm conditions *)
axCond[1]  := NOT GVL_IO.DI_EStopHealthy;
axCond[2]  := NOT GVL_IO.DI_DoorsClosed;
axCond[3]  := GVL_IO.DI_IndexServoFault OR (GVL_IO.DI_EStopHealthy AND GVL_IO.DI_DoorsClosed AND NOT GVL_IO.DI_IndexServoReady);
axCond[5]  := NOT GVL_IO.DI_AirHealthy;
axCond[12] := GVL_IO.DI_TankLow;
axCond[13] := GVL_IO.DI_TankLowLow;
xProducing := fbState.eState = E_PackMLState.EXECUTE OR fbState.eState = E_PackMLState.COMPLETING;
axCond[14] := (fbState.eState = E_PackMLState.EXECUTE OR (fbState.eState = E_PackMLState.SUSPENDED AND xInfeedWanted)) AND NOT GVL_IO.DI_InfeedBottlesOK;
axCond[15] := (xProducing OR fbState.eState = E_PackMLState.SUSPENDED) AND GVL_IO.DI_OutfeedFull;
axCond[16] := (xProducing OR fbState.eState = E_PackMLState.SUSPENDED) AND NOT GVL_IO.DI_CapChuteOK;
axCond[17] := FALSE;
FOR h := 1 TO 4 DO
    IF arTareIn[h] < GVL_Config.rLoadCellMinG OR arTareIn[h] > GVL_Config.rLoadCellMaxG
       OR arGross[h] < GVL_Config.rLoadCellMinG OR arGross[h] > GVL_Config.rLoadCellMaxG THEN
        axCond[17] := TRUE;
    END_IF;
END_FOR;
axCond[18] := GVL_IO.DI_BottleDown;
axCond[19] := NOT GVL_IO.DI_VisionReady;
axCond[21] := GVL_IO.DI_EStopHealthy AND GVL_IO.DI_DoorsClosed AND NOT GVL_IO.DI_PumpReady;

fbAlarm(axCond := axCond, axEvent := axEvent, xAckAll := GVL_HMI.xCmdAckAll, eAckOne := GVL_HMI.eCmdAckOne,
        xReset := xAlmReset, eResetAction := eAlmResetAction, udiNowMs := udiNowMs);
FOR g := 1 TO 22 DO axEvent[g] := FALSE; END_FOR;

(* ================================================== 3 + 4. reactions and PackML *)
fbState(
    xStart := xStartReq, xStop := xStopReq, xHold := xHoldReq, xUnhold := xUnholdReq,
    xReset := xResetReq, xClear := xClearReq,
    xAbortReq := fbAlarm.eAbortRaised <> E_AlarmCode.NONE OR xAbortLatched,
    xHoldReq := fbAlarm.eHoldRaised <> E_AlarmCode.NONE OR xHoldLatched,
    xHomed := xHomed, xPermissivesOk := xBasicOk,
    xStartCheckOk := xBasicOk AND NOT GVL_IO.DI_TankLowLow AND GVL_HMI.xSessionActive,
    xStepWait := eStep = E_CycleStep.WAIT,
    xStepAtRest := eStep = E_CycleStep.WAIT OR eStep = E_CycleStep.SETTLE,
    xTargetCovered := NOT xInfeedWanted,
    xMachineEmpty := (fbReg.uiCount + fbVerify.uiPendingReject + fbVerify.uiPendingOutfeed) = 0,
    xSuspendCond := xSuspend);
xAbortLatched := FALSE;
xHoldLatched := FALSE;
IF fbState.xResetCheckFailed OR fbState.xStartCheckFailed THEN axEvent[22] := TRUE; END_IF;
IF xStartReq OR xStopReq OR xHoldReq OR xUnholdReq OR xResetReq OR xClearReq THEN
    IF fbState.xCmdAccepted THEN GVL_HMI.iCmdResult := 1;
    ELSIF GVL_HMI.iCmdResult = 0 THEN GVL_HMI.iCmdResult := -1; GVL_HMI.sCmdReason := 'not possible in this state';
    END_IF;
END_IF;
IF fbState.xEnteredAborting THEN
    IF (fbReg.uiCount + fbVerify.uiPendingReject + fbVerify.uiPendingOutfeed) > 0 OR eStep = E_CycleStep.INDEX OR eStep = E_CycleStep.WORK THEN
        GVL_HMI.xLineClearancePending := TRUE;
    END_IF;
    eStep := E_CycleStep.WAIT;
    eRejPhase := E_StationPhase.IDLE;
    eJog := E_JogKind.NONE;
    GVL_HMI.eFirstAbort := fbAlarm.eAbortRaised;
END_IF;
xAborted := fbState.eState = E_PackMLState.ABORTING OR fbState.eState = E_PackMLState.ABORTED;
xProducing := fbState.eState = E_PackMLState.EXECUTE OR fbState.eState = E_PackMLState.COMPLETING;
xCycleState := xProducing OR fbState.eState = E_PackMLState.HOLDING OR fbState.eState = E_PackMLState.STOPPING;

(* ================================================== 5. machine cycle *)
FOR h := 1 TO 4 DO astEnqRej[h] := stEmpty; astEnqOut[h] := stEmpty; axRejectPush[h] := FALSE; END_FOR;
xWorkStart := FALSE;
GVL_IO.DO_IndexStart := FALSE;
GVL_IO.DO_InfeedEnable := FALSE;
tStep := tStep + GVL_Config.tScanCycle;

IF xCycleState THEN
    CASE eStep OF
        E_CycleStep.WAIT:
            IF xProducing AND xHomed AND NOT (axPumpBusy[1] OR axPumpBusy[2] OR axPumpBusy[3] OR axPumpBusy[4])
               AND (udiNowMs - udiLastIndexMs) >= (60000 / UINT_TO_UDINT(GVL_Setpoints.uiCycleRateLimit))
               AND NOT xSuspend
               AND NOT (fbState.eState = E_PackMLState.COMPLETING AND fbReg.uiCount = 0) THEN
                (* good bottles at discharge leave on this index: expect them at the outfeed *)
                FOR h := 1 TO 4 DO
                    IF GVL_Line.astReg[GVL_Config.G_DISCHARGE, h].xOccupied THEN
                        astEnqOut[h].xUsed := TRUE;
                        astEnqOut[h].udiId := GVL_Line.astReg[GVL_Config.G_DISCHARGE, h].udiId;
                        astEnqOut[h].usiHead := INT_TO_USINT(h);
                        GVL_Line.astReg[GVL_Config.G_DISCHARGE, h] := stEmptyRec;
                    END_IF;
                END_FOR;
                IF xIndexedOnce THEN GVL_HMI.udiLastCycleMs := udiNowMs - udiLastIndexMs; END_IF;
                xIndexedOnce := TRUE;
                udiLastIndexMs := udiNowMs;
                xInfeedThisIndex := fbState.eState = E_PackMLState.EXECUTE AND xInfeedWanted AND GVL_IO.DI_InfeedBottlesOK;
                eStep := E_CycleStep.INDEX; tStep := T#0MS;
            END_IF;

        E_CycleStep.INDEX:
            fbIndex(xRequest := TRUE, xInPosition := GVL_IO.DI_IndexInPosition);
            GVL_IO.DO_IndexStart := fbIndex.xCmdStart;
            GVL_IO.DO_InfeedEnable := xInfeedThisIndex;
            IF fbIndex.xDone THEN
                fbReg(xShift := TRUE, xClear := FALSE, axPresent := axPresent, astReg := GVL_Line.astReg, udiNextId := GVL_Line.udiNextBottleId);
                GVL_HMI.stCounters.udiLoaded := GVL_HMI.stCounters.udiLoaded + fbReg.usiLoaded;
                GVL_HMI.stCounters.udiCycles := GVL_HMI.stCounters.udiCycles + 1;
                eStep := E_CycleStep.SETTLE; tStep := T#0MS;
            ELSIF fbIndex.xTimeout THEN
                xAbortLatched := TRUE; axEvent[4] := TRUE;
            END_IF;

        E_CycleStep.SETTLE:
            IF xProducing AND tStep >= GVL_Config.tSettle THEN
                (* tare-in *)
                FOR h := 1 TO 4 DO
                    IF GVL_Line.astReg[GVL_Config.G_TARE_IN, h].xOccupied THEN
                        GVL_Line.astReg[GVL_Config.G_TARE_IN, h].rTareG := arTareIn[h];
                        GVL_Line.astReg[GVL_Config.G_TARE_IN, h].xTareValid := TRUE;
                        IF arTareIn[h] < GVL_HMI.stRecipe.rTareMinG OR arTareIn[h] > GVL_HMI.stRecipe.rTareMaxG THEN
                            IF GVL_Line.astReg[GVL_Config.G_TARE_IN, h].eReject = E_RejectReason.NONE THEN
                                GVL_Line.astReg[GVL_Config.G_TARE_IN, h].eReject := E_RejectReason.TARE;
                            END_IF;
                        END_IF;
                    END_IF;
                END_FOR;
                (* vision *)
                FOR h := 1 TO 4 DO
                    IF GVL_Line.astReg[GVL_Config.G_VISION, h].xOccupied THEN
                        GVL_Line.astReg[GVL_Config.G_VISION, h].xVisionDone := TRUE;
                        GVL_Line.astReg[GVL_Config.G_VISION, h].xVisionOk := axVisOk[h];
                        IF NOT axVisOk[h] AND GVL_Line.astReg[GVL_Config.G_VISION, h].eReject = E_RejectReason.NONE THEN
                            GVL_Line.astReg[GVL_Config.G_VISION, h].eReject := E_RejectReason.CAP_VISION;
                        END_IF;
                    END_IF;
                END_FOR;
                (* tare-out check-weigher and weight control *)
                (* IEC 61131-3 has no 2D array slices: copy the tare-out group in and out *)
                FOR h := 1 TO 4 DO astTareOut[h] := GVL_Line.astReg[GVL_Config.G_TARE_OUT, h]; END_FOR;
                fbWeigh(xEvaluate := TRUE, arGrossG := arGross, stRecipe := GVL_HMI.stRecipe,
                        rFillTrimPct := GVL_Setpoints.rFillTrimPct, xWeightControl := GVL_Setpoints.xWeightControl,
                        astGroup := astTareOut, astNozzle := GVL_HMI.astNozzle);
                FOR h := 1 TO 4 DO
                    GVL_Line.astReg[GVL_Config.G_TARE_OUT, h] := astTareOut[h];
                    IF fbWeigh.axHoldNozzle[h] THEN axHoldNozzle[h] := TRUE; END_IF;   (* latch the per-scan pulse *)
                END_FOR;
                IF fbWeigh.xConsecLimit THEN xHoldLatched := TRUE; axEvent[10] := TRUE; END_IF;
                IF fbWeigh.xCorrLimit THEN xHoldLatched := TRUE; axEvent[11] := TRUE; END_IF;
                (* fill selection: no bottle, no fill *)
                FOR h := 1 TO 4 DO
                    axFillSel[h] := GVL_Line.astReg[GVL_Config.G_FILL, h].xOccupied
                                    AND GVL_Line.astReg[GVL_Config.G_FILL, h].eReject = E_RejectReason.NONE
                                    AND NOT GVL_Line.astReg[GVL_Config.G_FILL, h].xFilled;
                    arVol[h] := GVL_HMI.stRecipe.rFillMl * (1.0 + GVL_Setpoints.rFillTrimPct / 100.0) * GVL_HMI.astNozzle[h].rCorrection;
                END_FOR;
                xAnyCap := FALSE;
                FOR h := 1 TO 4 DO
                    IF GVL_Line.astReg[GVL_Config.G_CAP, h].xOccupied THEN xAnyCap := TRUE; END_IF;
                END_FOR;
                (* reject station: move rejected bottles to the verify list and push *)
                eRejPhase := E_StationPhase.DONE;
                FOR h := 1 TO 4 DO
                    axRejHeads[h] := FALSE;
                    IF GVL_Line.astReg[GVL_Config.G_DISCHARGE, h].xOccupied AND GVL_Line.astReg[GVL_Config.G_DISCHARGE, h].eReject <> E_RejectReason.NONE THEN
                        axRejHeads[h] := TRUE;
                        astEnqRej[h].xUsed := TRUE;
                        astEnqRej[h].udiId := GVL_Line.astReg[GVL_Config.G_DISCHARGE, h].udiId;
                        astEnqRej[h].usiHead := INT_TO_USINT(h);
                        astEnqRej[h].eReason := GVL_Line.astReg[GVL_Config.G_DISCHARGE, h].eReject;
                        GVL_Line.astReg[GVL_Config.G_DISCHARGE, h] := stEmptyRec;
                        eRejPhase := E_StationPhase.DOWN;
                    END_IF;
                END_FOR;
                tRej := T#0MS;
                xWorkStart := TRUE;
                eStep := E_CycleStep.WORK; tStep := T#0MS;
            END_IF;

        E_CycleStep.WORK:
            ; (* stations run below *)
    END_CASE;
END_IF;

IF NOT xCycleState OR eStep <> E_CycleStep.INDEX THEN
    fbIndex(xRequest := FALSE, xInPosition := GVL_IO.DI_IndexInPosition);
END_IF;
IF fbState.eState = E_PackMLState.RESETTING THEN
    GVL_IO.DO_IndexStart := NOT GVL_IO.DI_IndexInPosition;   (* finish a partial index while homing *)
END_IF;

(* stations: called every scan so their timers and outputs stay consistent *)
fbFill(xStart := xWorkStart, xAbort := xAborted OR NOT xCycleState, axSelect := axFillSel, arVolumeMl := arVol,
       xBeamUp := GVL_IO.DI_NozzleBeamUp, xBeamDown := GVL_IO.DI_NozzleBeamDown, axPumpBusy := axPumpBusy);
IF xWorkStart THEN
    GVL_HMI.stCounters.udiSkippedDoses := GVL_HMI.stCounters.udiSkippedDoses + fbFill.usiSkipped;
END_IF;
IF fbFill.xDoseStarted THEN
    FOR h := 1 TO 4 DO
        IF axFillSel[h] THEN
            GVL_Line.astReg[GVL_Config.G_FILL, h].xFilled := TRUE;
            GVL_Line.astReg[GVL_Config.G_FILL, h].rDoseMl := arVol[h];
            GVL_Line.astReg[GVL_Config.G_FILL, h].udiCorrGen := GVL_HMI.astNozzle[h].udiGeneration;
        END_IF;
    END_FOR;
END_IF;
IF fbFill.xBeamTimeout THEN xAbortLatched := TRUE; axEvent[6] := TRUE; END_IF;
IF fbFill.xDoseTimeout THEN xAbortLatched := TRUE; axEvent[21] := TRUE; END_IF;

fbCap(xStart := xWorkStart, xAbort := xAborted OR NOT xCycleState, xAnyBottle := xAnyCap,
      xHeadUp := GVL_IO.DI_CapperUp, xHeadDown := GVL_IO.DI_CapperDown);
IF fbCap.xSampleTorque THEN
    FOR h := 1 TO 4 DO
        IF GVL_Line.astReg[GVL_Config.G_CAP, h].xOccupied THEN
            GVL_Line.astReg[GVL_Config.G_CAP, h].rTorqueNcm := arTorque[h];
            IF (arTorque[h] < GVL_HMI.stRecipe.rTorqueMin OR arTorque[h] > GVL_HMI.stRecipe.rTorqueMax)
               AND GVL_Line.astReg[GVL_Config.G_CAP, h].eReject = E_RejectReason.NONE THEN
                GVL_Line.astReg[GVL_Config.G_CAP, h].eReject := E_RejectReason.CAP_TORQUE;
            END_IF;
        END_IF;
    END_FOR;
END_IF;
IF fbCap.xTimeout THEN xAbortLatched := TRUE; axEvent[7] := TRUE; END_IF;

(* reject pushers: PUSH 250 ms, then CONFIRM until verified and home *)
tRej := tRej + GVL_Config.tScanCycle;
CASE eRejPhase OF
    E_StationPhase.DOWN:
        FOR h := 1 TO 4 DO axRejectPush[h] := axRejHeads[h]; END_FOR;
        IF tRej >= GVL_Config.tRejectPush THEN eRejPhase := E_StationPhase.ACT; END_IF;
    E_StationPhase.ACT:
        IF fbVerify.uiPendingReject = 0 AND GVL_IO.DI_RejectPushersHome THEN eRejPhase := E_StationPhase.DONE; END_IF;
ELSE
    ;
END_CASE;

IF eStep = E_CycleStep.WORK AND fbFill.ePhase = E_StationPhase.DONE AND fbCap.ePhase = E_StationPhase.DONE AND eRejPhase = E_StationPhase.DONE THEN
    eStep := E_CycleStep.WAIT; tStep := T#0MS;
END_IF;

(* ================================================== 6. confirmations *)
fbVerify(xRejectSensor := GVL_IO.DI_RejectConfirm, xOutfeedSensor := GVL_IO.DI_OutfeedCount, xFreeze := xAborted,
         xClear := FALSE, astEnqReject := astEnqRej, astEnqOutfeed := astEnqOut);
IF fbVerify.xRejectCounted THEN
    GVL_HMI.stCounters.udiRejected := GVL_HMI.stCounters.udiRejected + 1;
    IF fbVerify.eRejectReason <> E_RejectReason.NONE THEN
        GVL_HMI.stCounters.audiByReason[TO_INT(fbVerify.eRejectReason)] := GVL_HMI.stCounters.audiByReason[TO_INT(fbVerify.eRejectReason)] + 1;
    END_IF;
END_IF;
IF fbVerify.xGoodCounted THEN GVL_HMI.stCounters.udiGood := GVL_HMI.stCounters.udiGood + 1; END_IF;
IF fbVerify.xRejectTimeout THEN xAbortLatched := TRUE; axEvent[8] := TRUE; END_IF;
IF fbVerify.xOutfeedFault THEN xAbortLatched := TRUE; axEvent[9] := TRUE; END_IF;

(* ================================================== 7. jog *)
IF eJog <> E_JogKind.NONE AND NOT (fbState.eState = E_PackMLState.STOPPED OR fbState.eState = E_PackMLState.IDLE) THEN
    eJog := E_JogKind.NONE;
END_IF;
tJog := tJog + GVL_Config.tScanCycle;
CASE eJog OF
    E_JogKind.INDEX:
        fbIndex(xRequest := TRUE, xInPosition := GVL_IO.DI_IndexInPosition);
        GVL_IO.DO_IndexStart := fbIndex.xCmdStart;
        IF fbIndex.xDone THEN eJog := E_JogKind.NONE;
        ELSIF fbIndex.xTimeout THEN axEvent[4] := TRUE; eJog := E_JogKind.NONE;
        END_IF;
    E_JogKind.NOZZLE:
        IF NOT xJogBack THEN
            GVL_IO.DO_NozzleDive := TRUE;
            IF GVL_IO.DI_NozzleBeamDown THEN xJogBack := TRUE; tJog := T#0MS;
            ELSIF tJog >= GVL_Config.tNozzleTimeout THEN axEvent[6] := TRUE; eJog := E_JogKind.NONE;
            END_IF;
        ELSIF GVL_IO.DI_NozzleBeamUp THEN eJog := E_JogKind.NONE;
        ELSIF tJog >= GVL_Config.tNozzleTimeout THEN axEvent[6] := TRUE; eJog := E_JogKind.NONE;
        END_IF;
    E_JogKind.CAPPER:
        IF NOT xJogBack THEN
            GVL_IO.DO_CapperDown := TRUE;
            IF GVL_IO.DI_CapperDown THEN xJogBack := TRUE; tJog := T#0MS;
            ELSIF tJog >= GVL_Config.tCapperTimeout THEN axEvent[7] := TRUE; eJog := E_JogKind.NONE;
            END_IF;
        ELSIF GVL_IO.DI_CapperUp THEN eJog := E_JogKind.NONE;
        ELSIF tJog >= GVL_Config.tCapperTimeout THEN axEvent[7] := TRUE; eJog := E_JogKind.NONE;
        END_IF;
    E_JogKind.REJECT:
        IF tJog < GVL_Config.tJogPusher AND usiJogHead >= 1 AND usiJogHead <= 4 THEN
            axRejectPush[usiJogHead] := TRUE;
        ELSIF GVL_IO.DI_RejectPushersHome THEN eJog := E_JogKind.NONE;
        ELSIF tJog >= GVL_Config.tJogPusherReturn THEN axEvent[8] := TRUE; eJog := E_JogKind.NONE;
        END_IF;
ELSE
    ;
END_CASE;
(* Event alarms from steps 5-7 are evaluated at the start of the next scan;
   the latched flags make the state block abort or hold then. Outputs go
   safe in this scan already (step 8). *)

(* ================================================== 8. outputs *)
IF eJog = E_JogKind.NONE OR eJog = E_JogKind.INDEX THEN
    GVL_IO.DO_NozzleDive := fbFill.xDive;
    GVL_IO.DO_CapperDown := fbCap.xCmdDown;
END_IF;
GVL_IO.DO_CapperSpin := fbCap.xCmdSpin;
GVL_IO.DO_PumpDose_1 := fbFill.axDose[1]; GVL_IO.DO_PumpDose_2 := fbFill.axDose[2];
GVL_IO.DO_PumpDose_3 := fbFill.axDose[3]; GVL_IO.DO_PumpDose_4 := fbFill.axDose[4];
GVL_IO.AO_PumpVolume_1 := fbFill.arVolumeOut[1]; GVL_IO.AO_PumpVolume_2 := fbFill.arVolumeOut[2];
GVL_IO.AO_PumpVolume_3 := fbFill.arVolumeOut[3]; GVL_IO.AO_PumpVolume_4 := fbFill.arVolumeOut[4];
GVL_IO.DO_RejectPush_1 := axRejectPush[1]; GVL_IO.DO_RejectPush_2 := axRejectPush[2];
GVL_IO.DO_RejectPush_3 := axRejectPush[3]; GVL_IO.DO_RejectPush_4 := axRejectPush[4];

IF xAborted OR xAbortLatched THEN
    (* safe output image: every motion and dosing output off *)
    GVL_IO.DO_IndexStart := FALSE; GVL_IO.DO_NozzleDive := FALSE; GVL_IO.DO_CapperDown := FALSE; GVL_IO.DO_CapperSpin := FALSE;
    GVL_IO.DO_PumpDose_1 := FALSE; GVL_IO.DO_PumpDose_2 := FALSE; GVL_IO.DO_PumpDose_3 := FALSE; GVL_IO.DO_PumpDose_4 := FALSE;
    GVL_IO.DO_RejectPush_1 := FALSE; GVL_IO.DO_RejectPush_2 := FALSE; GVL_IO.DO_RejectPush_3 := FALSE; GVL_IO.DO_RejectPush_4 := FALSE;
    GVL_IO.DO_InfeedEnable := FALSE;
END_IF;

(* product tank inlet: hysteresis 40 % .. 80 %, closed when aborted *)
IF xAborted THEN
    xTankInlet := FALSE;
ELSIF GVL_IO.AI_TankLevel < GVL_Config.rTankInletOpenPct THEN
    xTankInlet := TRUE;
ELSIF GVL_IO.AI_TankLevel > GVL_Config.rTankInletClosePct THEN
    xTankInlet := FALSE;
END_IF;
GVL_IO.DO_TankInletValve := xTankInlet;
GVL_IO.DO_OutfeedRun := NOT xAborted;

GVL_IO.DO_LampRed := xAborted OR fbAlarm.xHighPresent;
GVL_IO.DO_LampGreen := xProducing;
GVL_IO.DO_LampAmber := fbState.eState = E_PackMLState.RESETTING OR fbState.eState = E_PackMLState.STARTING
                    OR fbState.eState = E_PackMLState.HOLDING OR fbState.eState = E_PackMLState.UNHOLDING
                    OR fbState.eState = E_PackMLState.COMPLETING OR fbState.eState = E_PackMLState.STOPPING
                    OR fbState.eState = E_PackMLState.ABORTING OR fbState.eState = E_PackMLState.CLEARING
                    OR fbState.eState = E_PackMLState.HELD OR fbState.eState = E_PackMLState.SUSPENDED
                    OR fbState.eState = E_PackMLState.COMPLETE;
GVL_IO.DO_Buzzer := fbAlarm.xUnackedMedium;

(* ================================================== 9. status *)
GVL_HMI.eState := fbState.eState;
GVL_HMI.eStep := eStep;
GVL_HMI.uiInMachine := fbReg.uiCount + fbVerify.uiPendingReject + fbVerify.uiPendingOutfeed;
GVL_HMI.uiPendingGood := uiPendingGood;
GVL_HMI.xStartReady := sStartBlock = '' AND fbState.eState = E_PackMLState.IDLE;

(* consume command pulses *)
GVL_HMI.xCmdStart := FALSE; GVL_HMI.xCmdStop := FALSE; GVL_HMI.xCmdHold := FALSE; GVL_HMI.xCmdUnhold := FALSE;
GVL_HMI.xCmdReset := FALSE; GVL_HMI.xCmdClear := FALSE; GVL_HMI.xCmdAckAll := FALSE; GVL_HMI.eCmdAckOne := E_AlarmCode.NONE;
GVL_HMI.xCmdConfirmClearance := FALSE; GVL_HMI.xCmdSetMode := FALSE; GVL_HMI.eJogReq := E_JogKind.NONE;
GVL_HMI.xCmdApplySetpoints := FALSE; GVL_HMI.xCmdLoadBatch := FALSE; GVL_HMI.xCmdUnloadBatch := FALSE;
END_PROGRAM
