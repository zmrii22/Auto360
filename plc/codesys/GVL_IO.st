(* =====================================================================
   AutoLine 360 - OLF-4 - logical I/O image
   STATUS: NOT COMPILER VERIFIED. PLC_RUNTIME_VALIDATION=NOT_VERIFIED.
   Mirrors: packages/contracts/src/io.ts (generated list: plc/io_dictionary.csv)

   Tag names match the TypeScript I/O image 1:1. AT %I* / %Q* are
   placeholders only: no rack, slot, terminal, voltage or wiring is implied.
   E-stop and guard tags are STATUS FEEDBACK from a separate, rated safety
   system. No safety function depends on this program.
   ===================================================================== *)
{attribute 'qualified_only'}
VAR_GLOBAL
    (* ---------------- operator panel and machine health ---------------- *)
    DI_StartPB          AT %I* : BOOL;
    DI_StopPB           AT %I* : BOOL;
    DI_ResetPB          AT %I* : BOOL;
    DI_EStopHealthy     AT %I* : BOOL;   (* status from safety relay, not a safety input *)
    DI_DoorsClosed      AT %I* : BOOL;   (* status from guard interlock system *)
    DI_AirHealthy       AT %I* : BOOL;
    (* ---------------- index servo ---------------- *)
    DI_IndexServoReady  AT %I* : BOOL;
    DI_IndexServoFault  AT %I* : BOOL;
    DI_IndexInPosition  AT %I* : BOOL;
    (* ---------------- fill station ---------------- *)
    DI_NozzleBeamUp     AT %I* : BOOL;
    DI_NozzleBeamDown   AT %I* : BOOL;
    DI_PumpReady        AT %I* : BOOL;
    DI_PumpBusy_1       AT %I* : BOOL;
    DI_PumpBusy_2       AT %I* : BOOL;
    DI_PumpBusy_3       AT %I* : BOOL;
    DI_PumpBusy_4       AT %I* : BOOL;
    (* ---------------- cap station ---------------- *)
    DI_CapperUp         AT %I* : BOOL;
    DI_CapperDown       AT %I* : BOOL;
    DI_CapChuteOK       AT %I* : BOOL;
    (* ---------------- infeed ---------------- *)
    DI_InfeedBottlesOK  AT %I* : BOOL;
    DI_BottlePresent_1  AT %I* : BOOL;
    DI_BottlePresent_2  AT %I* : BOOL;
    DI_BottlePresent_3  AT %I* : BOOL;
    DI_BottlePresent_4  AT %I* : BOOL;
    DI_BottleDown       AT %I* : BOOL;
    (* ---------------- product tank ---------------- *)
    DI_TankLow          AT %I* : BOOL;
    DI_TankLowLow       AT %I* : BOOL;
    (* ---------------- vision ---------------- *)
    DI_VisionReady      AT %I* : BOOL;
    DI_VisCapOK_1       AT %I* : BOOL;
    DI_VisCapOK_2       AT %I* : BOOL;
    DI_VisCapOK_3       AT %I* : BOOL;
    DI_VisCapOK_4       AT %I* : BOOL;
    (* ---------------- reject and outfeed verification ---------------- *)
    DI_RejectPushersHome AT %I* : BOOL;
    DI_RejectConfirm    AT %I* : BOOL;
    DI_OutfeedCount     AT %I* : BOOL;
    DI_OutfeedFull      AT %I* : BOOL;
    (* ---------------- analog inputs (engineering units) ---------------- *)
    AI_TareIn_1         AT %I* : REAL;   (* g *)
    AI_TareIn_2         AT %I* : REAL;
    AI_TareIn_3         AT %I* : REAL;
    AI_TareIn_4         AT %I* : REAL;
    AI_Gross_1          AT %I* : REAL;   (* g *)
    AI_Gross_2          AT %I* : REAL;
    AI_Gross_3          AT %I* : REAL;
    AI_Gross_4          AT %I* : REAL;
    AI_CapTorque_1      AT %I* : REAL;   (* N.cm *)
    AI_CapTorque_2      AT %I* : REAL;
    AI_CapTorque_3      AT %I* : REAL;
    AI_CapTorque_4      AT %I* : REAL;
    AI_TankLevel        AT %I* : REAL;   (* % *)

    (* ================= outputs ================= *)
    DO_IndexStart       AT %Q* : BOOL;
    DO_NozzleDive       AT %Q* : BOOL;
    DO_PumpDose_1       AT %Q* : BOOL;
    DO_PumpDose_2       AT %Q* : BOOL;
    DO_PumpDose_3       AT %Q* : BOOL;
    DO_PumpDose_4       AT %Q* : BOOL;
    AO_PumpVolume_1     AT %Q* : REAL;   (* mL *)
    AO_PumpVolume_2     AT %Q* : REAL;
    AO_PumpVolume_3     AT %Q* : REAL;
    AO_PumpVolume_4     AT %Q* : REAL;
    DO_CapperDown       AT %Q* : BOOL;
    DO_CapperSpin       AT %Q* : BOOL;
    DO_RejectPush_1     AT %Q* : BOOL;
    DO_RejectPush_2     AT %Q* : BOOL;
    DO_RejectPush_3     AT %Q* : BOOL;
    DO_RejectPush_4     AT %Q* : BOOL;
    DO_InfeedEnable     AT %Q* : BOOL;
    DO_OutfeedRun       AT %Q* : BOOL;
    DO_TankInletValve   AT %Q* : BOOL;
    DO_LampGreen        AT %Q* : BOOL;
    DO_LampAmber        AT %Q* : BOOL;
    DO_LampRed          AT %Q* : BOOL;
    DO_Buzzer           AT %Q* : BOOL;
END_VAR
